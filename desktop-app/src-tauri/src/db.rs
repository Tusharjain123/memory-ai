//! Local storage for the app's screens (the same SQLite schema the phone app
//! uses). Everything stays in this computer's app-data folder.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::types::{Value, ValueRef};
use rusqlite::{params_from_iter, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{Map, Number, Value as Json};

#[derive(Clone)]
pub struct Databases {
    dir: PathBuf,
    app: Arc<Mutex<Option<Connection>>>,
    settings: Arc<Mutex<Connection>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    last_insert_row_id: i64,
    changes: u64,
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

fn bind(value: &Json) -> Result<Value, String> {
    Ok(match value {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Integer(i64::from(*b)),
        Json::Number(n) => match n.as_i64() {
            Some(i) => Value::Integer(i),
            None => Value::Real(n.as_f64().ok_or("number out of range")?),
        },
        Json::String(s) => Value::Text(s.clone()),
        _ => return Err("unsupported SQLite parameter".into()),
    })
}

fn column(value: ValueRef<'_>) -> Json {
    match value {
        ValueRef::Null => Json::Null,
        ValueRef::Integer(i) => Json::Number(i.into()),
        ValueRef::Real(f) => Number::from_f64(f).map_or(Json::Null, Json::Number),
        ValueRef::Text(t) => Json::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => Json::Array(b.iter().map(|x| Json::Number((*x).into())).collect()),
    }
}

impl Databases {
    pub fn new(dir: &Path) -> Result<Self, String> {
        let settings = Connection::open(dir.join("settings.db")).map_err(|e| e.to_string())?;
        settings
            .execute_batch("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            .map_err(|e| e.to_string())?;
        Ok(Self {
            dir: dir.to_owned(),
            app: Arc::new(Mutex::new(None)),
            settings: Arc::new(Mutex::new(settings)),
        })
    }

    pub fn open(&self, name: &str) -> Result<(), String> {
        if !valid_name(name) {
            return Err("invalid database name".into());
        }
        let mut guard = self.app.lock().map_err(|e| e.to_string())?;
        if guard.is_none() {
            let connection = Connection::open(self.dir.join(name)).map_err(|e| e.to_string())?;
            connection
                .execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
                .map_err(|e| e.to_string())?;
            *guard = Some(connection);
        }
        Ok(())
    }

    fn with_app<T>(&self, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T, String> {
        let guard = self.app.lock().map_err(|e| e.to_string())?;
        let connection = guard.as_ref().ok_or("database is not open")?;
        f(connection).map_err(|e| e.to_string())
    }

    pub fn exec(&self, sql: &str) -> Result<(), String> {
        self.with_app(|c| c.execute_batch(sql))
    }

    pub fn run(&self, sql: &str, params: &[Json]) -> Result<RunResult, String> {
        let values = params.iter().map(bind).collect::<Result<Vec<_>, _>>()?;
        self.with_app(|c| {
            let changes = c.prepare(sql)?.execute(params_from_iter(values))? as u64;
            Ok(RunResult {
                last_insert_row_id: c.last_insert_rowid(),
                changes,
            })
        })
    }

    pub fn all(&self, sql: &str, params: &[Json], limit: Option<usize>) -> Result<Vec<Json>, String> {
        let values = params.iter().map(bind).collect::<Result<Vec<_>, _>>()?;
        self.with_app(|c| {
            let mut statement = c.prepare(sql)?;
            let names: Vec<String> = statement.column_names().iter().map(|s| (*s).to_owned()).collect();
            let mut rows = statement.query(params_from_iter(values))?;
            let mut out = Vec::new();
            while let Some(row) = rows.next()? {
                let mut object = Map::with_capacity(names.len());
                for (index, name) in names.iter().enumerate() {
                    object.insert(name.clone(), column(row.get_ref(index)?));
                }
                out.push(Json::Object(object));
                if limit.is_some_and(|l| out.len() >= l) {
                    break;
                }
            }
            Ok(out)
        })
    }

    pub fn kv_get(&self, key: &str) -> Result<Option<String>, String> {
        let c = self.settings.lock().map_err(|e| e.to_string())?;
        c.query_row("SELECT value FROM kv WHERE key = ?1", [key], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())
    }

    pub fn kv_set(&self, key: &str, value: &str) -> Result<(), String> {
        let c = self.settings.lock().map_err(|e| e.to_string())?;
        c.execute(
            "INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [key, value],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
    }

    pub fn kv_delete(&self, key: &str) -> Result<(), String> {
        let c = self.settings.lock().map_err(|e| e.to_string())?;
        c.execute("DELETE FROM kv WHERE key = ?1", [key])
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp() -> (PathBuf, Databases) {
        let dir = std::env::temp_dir().join(format!("memory-db-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let dbs = Databases::new(&dir).unwrap();
        dbs.open("memory.db").unwrap();
        (dir, dbs)
    }

    #[test]
    fn runs_the_phone_query_shapes() {
        let (dir, dbs) = temp();
        dbs.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, score REAL, flag INTEGER); PRAGMA user_version = 3;")
            .unwrap();
        let r = dbs.run("INSERT INTO t (name, score, flag) VALUES (?, ?, ?)", &[json!("a"), json!(1.5), json!(true)]).unwrap();
        assert_eq!((r.last_insert_row_id, r.changes), (1, 1));
        dbs.run("INSERT INTO t (name) VALUES (?)", &[json!(null)]).unwrap();
        let rows = dbs.all("SELECT * FROM t ORDER BY id", &[], None).unwrap();
        assert_eq!(rows[0], json!({"id": 1, "name": "a", "score": 1.5, "flag": 1}));
        assert_eq!(rows[1]["name"], Json::Null);
        assert_eq!(dbs.all("SELECT * FROM t", &[], Some(1)).unwrap().len(), 1);
        assert_eq!(dbs.all("PRAGMA user_version", &[], None).unwrap()[0]["user_version"], json!(3));
        dbs.exec("CREATE VIRTUAL TABLE f USING fts5(body)").unwrap(); // knowledge search needs FTS5
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_paths_as_names_and_keeps_settings() {
        let (dir, dbs) = temp();
        assert!(dbs.open("../escape.db").is_err());
        assert_eq!(dbs.kv_get("k").unwrap(), None);
        dbs.kv_set("k", "1").unwrap();
        dbs.kv_set("k", "2").unwrap();
        assert_eq!(dbs.kv_get("k").unwrap().as_deref(), Some("2"));
        dbs.kv_delete("k").unwrap();
        assert_eq!(dbs.kv_get("k").unwrap(), None);
        std::fs::remove_dir_all(dir).unwrap();
    }
}

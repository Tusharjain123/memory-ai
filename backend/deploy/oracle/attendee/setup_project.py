# One-time: create the Reweave organization, project, API key and webhook secret
# inside Attendee, and write them to the given file (mode 600) for backend.env.
# Run: docker compose run --rm -v /tmp:/out attendee-app python manage.py shell -c "exec(open('/out/setup_project.py').read())"
import base64, os
from accounts.models import Organization
from bots.models import ApiKey, Project, WebhookSecret

org, _ = Organization.objects.get_or_create(name="Reweave", defaults={"centicredits": 1_000_000_000})
project, _ = Project.objects.get_or_create(name="Reweave", organization=org)
_, api_key = ApiKey.create(project=project, name="reweave-backend")
secret = project.webhook_secrets.order_by("id").first() or WebhookSecret.objects.create(project=project)
out = "/out/attendee-credentials.env"
with open(out, "w") as f:
    f.write(f"ATTENDEE_API_KEY={api_key}\n")
    f.write(f"ATTENDEE_WEBHOOK_SECRET={base64.b64encode(secret.get_secret()).decode()}\n")
os.chmod(out, 0o600)
print("Wrote", out)

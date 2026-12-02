/* Runs inside a rendered /use-cases/<slug> page (reduced motion, so every
   visual sits on its finished frame) and replaces the view with a 1200×630
   share card: brand, audience, use-case name and question on the left, the
   page's own visual on the right. Uses the page's fonts and theme tokens. */
(() => {
  const figure = document.querySelector("main figure");
  const stage = figure.lastElementChild.cloneNode(true);
  const brand = document.querySelector('header a[aria-label="Reweave home"]').cloneNode(true);
  const name = document.querySelector('nav[aria-label="Breadcrumb"] [aria-current="page"]').textContent.trim();
  const audience = document.querySelector("#use-case-title").previousElementSibling.textContent.trim();
  const question = (figure.querySelector("figcaption").textContent.match(/“([^”]+)”/) || [])[1] || "";

  const el = (tag, style, text) => {
    const node = document.createElement(tag);
    Object.assign(node.style, style);
    if (text) node.textContent = text;
    return node;
  };

  const card = el("div", {
    position: "fixed",
    inset: "0",
    width: "1200px",
    height: "630px",
    zIndex: "2147483647",
    overflow: "hidden",
    background:
      "radial-gradient(circle at 78% 30%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 46%)," +
      "radial-gradient(circle at 12% 90%, color-mix(in srgb, var(--olive, var(--accent)) 14%, transparent), transparent 40%)," +
      "radial-gradient(color-mix(in srgb, var(--ink) 9%, transparent) 1px, transparent 1.4px) 0 0 / 22px 22px," +
      "var(--bg)",
    fontFamily: "var(--font-display)",
    color: "var(--ink)",
  });

  const left = el("div", {
    position: "absolute",
    left: "64px",
    top: "56px",
    bottom: "56px",
    width: "480px",
    display: "flex",
    flexDirection: "column",
  });
  brand.style.transform = "scale(1.25)";
  brand.style.transformOrigin = "left top";
  left.append(brand);
  left.append(el("p", { marginTop: "64px", fontSize: "22px", fontWeight: "500", color: "var(--accent-ink)" }, audience));
  const heading = el("p", { marginTop: "14px", fontSize: "64px", fontWeight: "600", lineHeight: "1.04", letterSpacing: "-0.04em" }, name);
  left.append(heading);
  if (question) {
    const ask = el("p", {
      marginTop: "28px",
      alignSelf: "flex-start",
      maxWidth: "100%",
      padding: "12px 20px",
      borderRadius: "999px",
      border: "1px solid var(--line-strong)",
      background: "var(--surface)",
      fontSize: "19px",
      color: "var(--ink)",
    }, `“${question}”`);
    left.append(ask);
  }
  left.append(el("p", { marginTop: "auto", fontSize: "19px", color: "var(--faint)" }, "tryreweave.app/use-cases"));
  card.append(left);
  document.body.append(card);
  // Shrink the heading until its longest word fits the column, then cap it at three lines.
  for (let size = 64; size > 36 && (heading.scrollWidth > 480 || heading.offsetHeight > size * 1.04 * 3 + 2); size -= 2)
    heading.style.fontSize = `${size - 2}px`;

  // The page's own visual, scaled to fit the right half and fading out at the bottom.
  const right = el("div", {
    position: "absolute",
    right: "48px",
    top: "48px",
    width: "560px",
    transformOrigin: "right top",
    maskImage: "linear-gradient(to bottom, #000 82%, transparent 100%)",
    WebkitMaskImage: "linear-gradient(to bottom, #000 82%, transparent 100%)",
  });
  right.append(stage);
  card.append(right);

  const height = right.getBoundingClientRect().height;
  const scale = Math.min(1, 560 / height);
  right.style.transform = `scale(${scale})`;
  window.scrollTo(0, 0);
  return { name, audience, question, scale: Math.round(scale * 100) / 100 };
})();

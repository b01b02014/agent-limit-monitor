const fs = require("node:fs");
const path = require("node:path");

const roots = [
  path.join(process.cwd(), "src", "renderer"),
  path.join(process.cwd(), "index.html"),
  path.join(process.cwd(), "widget.html")
];
const forbidden = /[\u2013\u2014]/;
const failures = [];

function visit(target) {
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) visit(path.join(target, entry));
    return;
  }
  if (!/\.(?:ts|tsx|css|html)$/.test(target)) return;
  const lines = fs.readFileSync(target, "utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    if (forbidden.test(line)) failures.push(`${path.relative(process.cwd(), target)}:${index + 1}`);
  });
}

roots.forEach(visit);
if (failures.length) {
  console.error(`Visible copy contains forbidden dash characters:\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("Visible copy check passed.");

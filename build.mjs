import {readFileSync, writeFileSync, mkdirSync} from "node:fs";
const read = file => readFileSync(new URL("./src/" + file, import.meta.url), "utf8");
const html = read("index.html")
  .replace('<link rel="stylesheet" href="style.css">', () => "<style>\n" + read("style.css") + "\n</style>")
  .replace(/<script src="([\w.-]+)"><\/script>/g,
    (_, name) => "<script>\n" + read(name) + "\n</script>");
writeFileSync(new URL("./Mandelbrot.html", import.meta.url), html);
const site = new URL("./docs/", import.meta.url);
mkdirSync(site, {recursive:true});
writeFileSync(new URL("index.html",site), html);
writeFileSync(new URL(".nojekyll",site), "");

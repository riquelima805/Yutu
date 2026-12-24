import { gzipSync } from "node:zlib";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const name = readdirSync("dist/assets").find((n) =>
  /^aleo_wasm-.*\.wasm$/.test(n),
);
if (!name) throw Error("Missing Aleo Testnet module");
const file = "dist/assets/" + name;
const data = readFileSync(file);
for (let i = 0; i < data.length; i += 1048576) {
  writeFileSync(
    file.slice(0, -5) + "-" + i / 1048576 + ".bin",
    gzipSync(data.subarray(i, i + 1048576)),
  );
}

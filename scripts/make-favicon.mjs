import Jimp from "jimp";
import fs from "fs";

const srcAsset =
  "C:/Users/Teruel/.cursor/projects/d-RECREONEWWEB/assets/c__Users_Teruel_AppData_Roaming_Cursor_User_workspaceStorage_empty-window_images_recreofriends-71e23883-5c47-47ea-ab6b-da938559b33e.png";

const img = await Jimp.read(
  fs.existsSync(srcAsset) ? srcAsset : "public/favicon-mark.png"
);
const w = img.bitmap.width;
const h = img.bitmap.height;

// White+alpha mask (RGB irrelevant for destination-in; white helps SVG luminance masks)
const white = new Jimp(w, h, 0x00000000);
const red = new Jimp(w, h, 0x00000000);
img.scan(0, 0, w, h, (_x, _y, idx) => {
  const a = img.bitmap.data[idx + 3];
  if (a > 0) {
    white.bitmap.data[idx] = 255;
    white.bitmap.data[idx + 1] = 255;
    white.bitmap.data[idx + 2] = 255;
    white.bitmap.data[idx + 3] = a;
    red.bitmap.data[idx] = 0xff;
    red.bitmap.data[idx + 1] = 0x2d;
    red.bitmap.data[idx + 2] = 0x2d;
    red.bitmap.data[idx + 3] = a;
  }
});

await white.writeAsync("public/favicon-mark.png");
await red.writeAsync("public/favicon-static.png");

const markBuf = fs.readFileSync("public/favicon-mark.png");
const b64 = markBuf.toString("base64");

// Fit mark into 64×64 with padding
const pad = 4;
const scale = Math.min((64 - pad * 2) / w, (64 - pad * 2) / h);
const dw = +(w * scale).toFixed(2);
const dh = +(h * scale).toFixed(2);
const dx = +((64 - dw) / 2).toFixed(2);
const dy = +((64 - dh) / 2).toFixed(2);

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64" width="64" height="64">
  <defs>
    <mask id="friends" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
      <image x="${dx}" y="${dy}" width="${dw}" height="${dh}" href="data:image/png;base64,${b64}" xlink:href="data:image/png;base64,${b64}"/>
    </mask>
  </defs>
  <rect width="64" height="64" fill="#FF2D2D" mask="url(#friends)"/>
</svg>
`;

fs.writeFileSync("public/favicon.svg", svg);
console.log("favicon.svg", svg.length, "bytes; mark", w, "x", h);

const fs = require('fs');
const path = require('path');

const gradlePath = path.resolve(__dirname, '../android/app/build.gradle');
const appJsonPath = path.resolve(__dirname, '../app.json');

let gradle = fs.readFileSync(gradlePath, 'utf8');
const codeMatch = gradle.match(/versionCode\s+(\d+)/);
const nameMatch = gradle.match(/versionName\s+"([^"]+)"/);

if (!codeMatch || !nameMatch) {
  console.error('Could not find versionCode or versionName in build.gradle');
  process.exit(1);
}

const currentCode = parseInt(codeMatch[1], 10);
const currentName = nameMatch[1].trim();
const nextCode = currentCode + 1;

const parts = currentName.split('.').map((p) => parseInt(p, 10));
let nextName;
if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
  nextName = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
} else {
  nextName = `${currentName}.${nextCode}`;
}

gradle = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${nextCode}`)
  .replace(/versionName\s+"[^"]+"/, `versionName "${nextName}"`);

fs.writeFileSync(gradlePath, gradle, 'utf8');

const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
if (appJson?.expo) {
  appJson.expo.version = nextName;
}
fs.writeFileSync(appJsonPath, JSON.stringify(appJson, null, 2) + '\n', 'utf8');

console.log(`Bumped APK version: v${currentName} (#${currentCode}) -> v${nextName} (#${nextCode})`);

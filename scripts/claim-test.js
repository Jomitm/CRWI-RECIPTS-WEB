const { exec } = require("child_process");

const url = "http://localhost:3000/claim-test.html";
const noOpen = process.argv.includes("--no-open");

console.log("Claim test page:", url);
console.log("Make sure your app is running: npm run dev");

if (noOpen) {
  console.log("Skipping browser open because --no-open was provided.");
  process.exit(0);
}

function openUrl(targetUrl) {
  if (process.platform === "win32") {
    exec(`start "" "${targetUrl}"`);
    return;
  }
  if (process.platform === "darwin") {
    exec(`open "${targetUrl}"`);
    return;
  }
  exec(`xdg-open "${targetUrl}"`);
}

try {
  openUrl(url);
  console.log("Attempted to open your browser.");
} catch (error) {
  console.error("Could not open browser automatically:", error);
}

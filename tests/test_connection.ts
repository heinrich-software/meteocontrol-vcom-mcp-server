import { spawn } from "child_process";
import path from "path";

const serverPath = path.join(__dirname, "../src/index.ts");
const env = { ...process.env, METEOCONTROL_API_KEY: "test-key" };

const server = spawn("npx", ["ts-node", serverPath], {
  env,
  stdio: ["pipe", "pipe", "inherit"]
});

server.stdout.on("data", (data) => {
  console.log("Server stdout:", data.toString());
  // If we receive anything on stdout, it's a good sign it's running stdio transport
  // In a real MCP handshake we'd expect JSON-RPC
});

server.on("close", (code) => {
  console.log(`Server exited with code ${code}`);
});

// Send initialize request
const initRequest = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "test-client", version: "1.0" }
  }
};

setTimeout(() => {
  server.stdin.write(JSON.stringify(initRequest) + "\n");
}, 1000);

// Close after 3 seconds
setTimeout(() => {
  server.kill();
}, 3000);

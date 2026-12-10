"use strict";
const port = process.argv[2], filename = process.argv[3];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket, nextId = 0;
const pending = new Map(), errors = [];
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, {resolve, reject});
    socket.send(JSON.stringify({id, method, params}));
  });
}
async function run() {
  let target;
  for (let i = 0; i < 100; i++) {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = targets.find(t => t.type === "page" && t.url.includes(filename));
    if (target) break;
    await delay(50);
  }
  if (!target) throw new Error("Test page was not opened");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const task = pending.get(message.id); pending.delete(message.id);
      if (message.error) task.reject(new Error(message.error.message)); else task.resolve(message.result);
    }
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
  };
  await call("Runtime.enable");
  let status = "RUNNING";
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const result = await call("Runtime.evaluate", {expression:'document.getElementById("result")?.textContent',returnByValue:true});
    status = result.result?.value || "RUNNING";
    if (status.startsWith("PASS:") || status.startsWith("FAIL:")) break;
    await delay(100);
  }
  console.log(status);
  if (!status.startsWith("PASS:")) {
    if (errors.length) console.error(errors.join("\n"));
    process.exitCode = 1;
  }
  socket.send(JSON.stringify({id:++nextId,method:"Browser.close"}));
  await delay(150);
  socket.close();
}
run().catch(error => { console.error(error.stack); process.exitCode = 1; if (socket) socket.close(); });

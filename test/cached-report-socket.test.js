import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { initSocket, getIO } from "../src/socket/index.js";

test("a cached report above 1 MB crosses the real socket without disconnecting", { timeout: 8000 }, async t => {
  const server = createServer();
  initSocket(server);
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const received = Promise.withResolvers();
  const payload = { reference: "PGR", bills: "x".repeat(1200000) };
  getIO().on("connection", socket => socket.on("cache-test", value => {
    assert.equal(value.reference, "PGR");
    assert.equal(value.bills.length, payload.bills.length);
    socket.emit("cache-test-result", { success: true, length: value.bills.length });
  }));
  const client = new WebSocket(`ws://127.0.0.1:${server.address().port}/socket.io/?EIO=4&transport=websocket`);
  t.after(async () => { client.close(); await new Promise(resolve => getIO().close(resolve)); });
  client.addEventListener("error", () => received.reject(new Error("Socket report transfer failed")));
  client.addEventListener("close", () => received.reject(new Error("Socket closed before report completion")));
  client.addEventListener("message", ({ data }) => {
    const packet = String(data);
    if (packet.startsWith("0")) client.send("40");
    else if (packet.startsWith("40")) client.send("42" + JSON.stringify(["cache-test", payload]));
    else if (packet === "2") client.send("3");
    else if (packet.startsWith("42")) {
      const [event, result] = JSON.parse(packet.slice(2));
      if (event === "cache-test-result") received.resolve(result);
    }
  });
  assert.deepEqual(await received.promise, { success: true, length: 1200000 });
});

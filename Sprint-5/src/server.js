const { createApp } = require('./api');
const { seedDemo } = require('./demo');
const port = Number(process.env.PORT || 3004); // 3001-3003 sudah dipakai Squad 5
const app = createApp();
if (process.env.SEED !== '0') seedDemo(app);
app.server.listen(port, () => console.log(`Squad 4 Sprint 5 - API & UI extranet: http://localhost:${port}  (owner demo: owner-demo)`));

const { createApp } = require('./api');
const { seedDemo } = require('./demo');
const port = Number(process.env.PORT || 3004);
const app = createApp();
if (process.env.SEED !== '0') seedDemo(app);
app.server.listen(port, () => console.log(`Sprint 5 - API & UI extranet, marketplace transportasi, kalkulator rute: http://localhost:${port}  (owner demo: owner-demo)`));

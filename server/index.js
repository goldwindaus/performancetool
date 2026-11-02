const { authConfigFromEnv } = require('./auth');
const { configFromEnv: sqlConfigFromEnv } = require('./data/pool');

authConfigFromEnv();
sqlConfigFromEnv();

const app = require('./app');
const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});

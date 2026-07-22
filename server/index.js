import './env.js'
import { migrate } from './db.js'
import { createApp } from './app.js'

const port = process.env.PORT || 3001

migrate()
  .then(() => {
    createApp().listen(port, () => console.log(`flow server listening on :${port}`))
  })
  .catch((err) => {
    console.error('Migration failed:', err)
    process.exit(1)
  })

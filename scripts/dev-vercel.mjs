import { localServer } from '../server/http.mjs';
import { createVercelHandler,platformEnvironment } from '../server/vercel.mjs';
platformEnvironment(); // Fail before listening if persistent storage is not configured.
const port=Number(process.env.PORT||3000),server=localServer(createVercelHandler());
server.listen(port,'127.0.0.1',()=>console.log(`TKB Vercel adapter: http://127.0.0.1:${port}. Uses the Turso/Blob resources from .env.local.`));

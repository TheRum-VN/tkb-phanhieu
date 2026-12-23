import { handleApi } from '../../cloudflare/api.mjs';
export const onRequest = ({ request, env }) => handleApi(request, env);

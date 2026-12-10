import { handleApi } from '$lib/hostApi.js';

export const config = { maxDuration: 60 };
export const GET = ({ request, params, url }) => handleApi(request, `/v1/${params.path}${url.search}`);
export const POST = GET;

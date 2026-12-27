// 合言葉の確認も配信も、本体（server/worker.js）が行う。
export default { fetch: (request, env) => env.SITE.fetch(request) };

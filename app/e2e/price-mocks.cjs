// The two price hosts the app reads (src/lib/prices.ts), answered in tests so
// no suite depends on the market or the network.
//   fixedPrices(browser): every context the browser makes from then on gets
//     fixed prices (ARROW $0.10, ETH $2,000), answered by fetch() inside the
//     page. No request interception: context.route turns off the browser cache
//     and slows every request, which changes other suites' timing (a goto
//     right after a reload can beat the router's first navigation). One line
//     per suite.
//   routePrices(context, state): one context's answers at the network, read
//     from `state` at each request so a test can change them: state.llama and
//     state.gecko are { arrow, eth, at?, confidence? } to answer with, or an
//     HTTP status to fail with. Returns the number of calls each host got.
//     For e2e/prices.cjs.
const ARROW = '0x736609d310b5f925531b5ad895925cb0586f6241';
const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const CORS = { 'access-control-allow-origin': '*' };

// DefiLlama's /prices/current shape; `confidence` is ARROW's (ETH's stays 0.999).
const llamaBody = ({ arrow, eth, at = Date.now(), confidence = 0.99 }) => ({
  coins: {
    ...(arrow != null && { [`ethereum:${ARROW}`]: { decimals: 18, symbol: 'ARROW', price: arrow, timestamp: Math.floor(at / 1000), confidence } }),
    ...(eth != null && { 'coingecko:ethereum': { symbol: 'ETH', price: eth, timestamp: Math.floor(at / 1000), confidence: 0.999 } }),
  },
});
// GeckoTerminal's /simple/networks/eth/token_price shape: prices as strings, by address.
const geckoBody = ({ arrow, eth }) => ({
  data: { id: 'mock', type: 'simple_token_price', attributes: { token_prices: { ...(arrow != null && { [ARROW]: String(arrow) }), ...(eth != null && { [WETH]: String(eth) }) } } },
});

async function routePrices(context, state) {
  const calls = { llama: 0, gecko: 0 };
  const answer = (route, spec, body) =>
    typeof spec === 'number'
      ? route.fulfill({ status: spec, headers: CORS, body: 'unavailable' })
      : route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body(spec)) });
  await context.route('https://coins.llama.fi/**', (route) => { calls.llama++; return answer(route, state.llama, llamaBody); });
  await context.route('https://api.geckoterminal.com/**', (route) => { calls.gecko++; return answer(route, state.gecko, geckoBody); });
  return calls;
}

const FIXED = { arrow: 0.1, eth: 2000 };
// Runs in the page before its own scripts, so the app's fetch() is this one.
function fixedFetch({ arrow, eth, arrowAddress, wethAddress }) {
  const real = window.fetch.bind(window);
  const json = (body) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const t = Math.floor(Date.now() / 1000);
    if (url.startsWith('https://coins.llama.fi/')) {
      return json({ coins: {
        [`ethereum:${arrowAddress}`]: { decimals: 18, symbol: 'ARROW', price: arrow, timestamp: t, confidence: 0.99 },
        'coingecko:ethereum': { symbol: 'ETH', price: eth, timestamp: t, confidence: 0.999 },
      } });
    }
    if (url.startsWith('https://api.geckoterminal.com/')) {
      return json({ data: { attributes: { token_prices: { [arrowAddress]: String(arrow), [wethAddress]: String(eth) } } } });
    }
    return real(input, init);
  };
}
function fixedPrices(browser) {
  const newContext = browser.newContext.bind(browser);
  // browser.newPage() goes through newContext too.
  browser.newContext = async (options) => {
    const context = await newContext(options);
    await context.addInitScript(fixedFetch, { ...FIXED, arrowAddress: ARROW, wethAddress: WETH });
    return context;
  };
  return browser;
}

module.exports = { ARROW, WETH, FIXED, routePrices, fixedPrices };

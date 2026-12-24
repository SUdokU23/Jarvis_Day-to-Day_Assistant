const { BlockList, isIPv4 } = require('node:net');

const blocked = new BlockList();
// IPv4 only. Reject special-use networks, multicast, reserved space and Azure's platform IP.
for (const subnet of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3', '168.63.129.16/32',
]) {
  const [address, bits] = subnet.split('/');
  blocked.addSubnet(address, Number(bits));
}

function target(value, publisher, base) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) return null;
  const url = URL.parse(value, base);
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  const host = url.hostname;
  if (host.length > 253 || !host.includes('.') || isIPv4(host) ||
      host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      /\.(localhost|local|internal|home|lan|arpa|invalid|test|example|onion)$/.test(host)) return null;
  if (publisher === 'techcrunch' && (host !== 'techcrunch.com' ||
      !/^\/\d{4}\/\d{2}\/\d{2}\/[a-z0-9-]+\/?$/.test(url.pathname))) return null;
  if (publisher === 'telegraph') {
    if (!['www.telegraph.co.uk', 'telegraph.co.uk'].includes(host)) return null;
    // These sections publish dated RSS items without a date in the permalink.
    // story() still requires an explicit publication time inside the requested window.
    const dated = /\/\d{4}\/\d{2}\/\d{2}\/[a-z0-9-]+\/?$/.test(url.pathname);
    const section = /^\/(?:global-health\/[a-z0-9-]+|travel\/destinations\/(?:[a-z0-9-]+\/)+articles)\/[a-z0-9]+(?:-[a-z0-9]+)+\/?$/.test(url.pathname);
    if (!dated && !section) return null;
  }
  url.hash = '';
  return url;
}

function publicAddresses(addresses) {
  return addresses.length > 0 && addresses.every(ip => isIPv4(ip) && !blocked.check(ip));
}

module.exports = { target, publicAddresses };

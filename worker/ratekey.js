// What a visitor is rate-limited by. IPv4: the address. IPv6: the /64 network, because one home or
// server usually gets a whole /64 (billions of addresses) and could otherwise rotate past the limit.

export function rateKeySource(ip) {
  if (!ip) return "local";
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = ip.includes("::") && tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return `${groups.slice(0, 4).map((g) => String(parseInt(g || "0", 16))).map((n) => Number(n).toString(16)).join(":")}::/64`;
}

const fs = require('node:fs');
const path = require('node:path');

const file = path.resolve(process.cwd(), 'pages/inventory.tsx');
const source = fs.readFileSync(file, 'utf8');

const checks = [
  ['low/out-of-stock status is actionable', /item\.status === 'out_of_stock' \|\| item\.status === 'low'[\s\S]*?onClick=\{\(\) => \{[\s\S]*?setSelectedReceiveProductId\(String\(item\.product_id\)\)[\s\S]*?setActiveTab\('receive'\)/],
  ['receive tab is controlled by navigation state', /<Tabs value=\{activeTab\} onValueChange=\{setActiveTab\}/],
  ['selected product is prefilled in receive form', /defaultValues: \{ product_id: selectedReceiveProductId, quantity: 1/],
  ['receive form resets when quick-selected product changes', /useEffect\(\(\) => \{\s*reset\(\{ product_id: selectedReceiveProductId/],
];

for (const [label, pattern] of checks) {
  if (!pattern.test(source)) {
    throw new Error('[inventory-quick-receive-ui] ' + label + ' — FAILED');
  }
  console.log('[inventory-quick-receive-ui] ' + label + ' — PASS');
}

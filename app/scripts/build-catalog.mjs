import { readFileSync, writeFileSync } from 'node:fs';
import { parseProduct } from './parse-product.mjs';

const rows = JSON.parse(readFileSync(new URL('../../data/eg_drugs.json', import.meta.url)));
const products = rows.map(parseProduct);
writeFileSync(new URL('../public/catalog.json', import.meta.url), JSON.stringify(products));
console.log(`${products.length} products`);

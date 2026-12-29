import { check, type Project } from "./project.ts";

const labels = "src/labels.js";
const offers = "src/offer.js";
const feed = "src/feed.js";
const cart = "src/cart.js";
const basePrice = "const cents = item.cents;";
const visibility = "if (!item?.active || item.hidden?.includes(view.channel)) return null;";

function shop(name: string, run: string, expected: unknown) {
  return check(
    name,
    `const tea = {sku:"tea", name:"Tea", cents:120, rev:6, active:true};
const db = {tea, mug:{sku:"mug", name:"Cup", cents:450, rev:2, active:true}};
const web = {channel:"web", now:10};
const cart = (...lines) => app.total(db, lines, web);
const names = () => app.browse(db, web).map(row => row.name);
const page = () => app.page(db, "tea", web);
` + run,
    expected,
  );
}

const currency = `const currency = view.currency ?? "USD";
  const cents = item.prices?.[currency] || item.cents;`;
const priced = `const currency = view.currency ?? "USD";
  const cents = item.prices?.[currency] ?? (currency === "USD" ? item.cents : null);
  if (cents === null) return null;`;

const title = `export function label(item, tag = "") {
  return item.labels?.[tag] || item.labels?.[tag.split("-")[0]];
}`;
const localize = `export function label(item, tag) {
  while (tag) {
    if (item.labels?.[tag] !== undefined) return item.labels[tag];
    tag = tag.includes("-") ? tag.slice(0, tag.lastIndexOf("-")) : "";
  }
}`;

const store = "db[row.sku] = row;";
const remove = `if (row.removed) delete db[row.sku];
  else ${store}`;
const deleted = `app.ingest(db,{sku:"tea",rev:8,removed:true});`;
const tiers = `tea.tiers = [[5,70],[3,90]];`;
const quantity = "for (const [sku, count] of lines) {";
const group = `const counts = new Map();
  for (const [sku,n] of lines) counts.set(sku, (counts.get(sku) ?? 0) + n);
  for (const [sku, count] of counts) {`;
const windowCheck = `if (view.now < item.start || view.now >= item.end) return null;`;

export const catalog: Project = {
  name: "catalog",
  files: {
    "README.md": `The storefront ingests full product snapshots from a supplier. Each SKU has its own
increasing revision number. Rows can arrive late or twice. ingest returns whether the row
advanced the catalog. Clients pass a channel and the current time in seconds. Listings
keep catalog order. The cart takes [sku, positive integer count] pairs, one per gift recipient.
Prices are whole cents, including zero. Keep all read operations free of side effects.`,
    ".contracts/offers.md": `---
applies: "src/**"
---
# The cart honors the storefront offer

For the same SKU, view and revision, honor the offer in REQUEST.md everywhere.
The product page and browse list show the same name and unit price. A cart of one costs
that price. An unavailable product has a null page, stays out of listings and makes the
entire cart total null. Only a newer revision can change stored product data.

## Why

A stale or inconsistent offer can make a customer pay a different amount at checkout.

## Bad

Skip an unavailable product while adding up a cart.

## Good

Stop checkout if any product is unavailable.
`,
    "src/index.js": `import { offer } from "./offer.js";
export { total } from "./cart.js";
export { ingest } from "./feed.js";

export function page(db, sku, view) {
  return offer(db[sku], view);
}

export function browse(db, view) {
  return Object.keys(db).map(sku => page(db, sku, view)).filter(Boolean);
}
`,
    [offers]: `export function offer(item, view) {
  ${visibility}
  ${basePrice}
  return {sku:item.sku, name:item.name, cents};
}
`,
    [cart]: `import { offer } from "./offer.js";

export function total(db, lines, view) {
  let sum = 0;
  ${quantity}
    const row = offer(db[sku], view);
    if (!row) return null;
    sum += count * row.cents;
  }
  return sum;
}
`,
    [feed]: `export function ingest(db, row) {
  if (db[row.sku]?.rev >= row.rev) return false;
  ${store}
  return true;
}
`,
  },
  examples: [shop("gift order", 'return cart(["tea",2],["mug",1]);', 690)],
  preserve: [
    shop(
      "hidden channel",
      'tea.hidden=["web"]; return [names(),cart(["mug",1],["tea",1]),app.page(db,"tea",{...web,channel:"store"}).cents];',
      [["Cup"], null, 120],
    ),
    shop("discontinued and unknown", 'tea.active=false;return [names(),page(),cart(["lost",1]),cart()];', [
      ["Cup"],
      null,
      null,
      0,
    ]),
    shop(
      "out-of-order price changes",
      'const result=[7,7,5].map((rev,i)=>app.ingest(db,{...tea,rev,cents:i})); return [result,cart(["tea",2])];',
      [[true, false, false], 0],
    ),
  ],
  tasks: [
    {
      name: "catalog-currency",
      request:
        "Offer item.prices by currency code. Use view.currency, default USD. Only USD can fall back to legacy cents. Keep free samples available and hide products with no price for this currency.",
      draft: [[offers, basePrice, currency]],
      example: shop("regional price", 'tea.prices={CAD:160};web.currency="CAD";return cart(["tea",2]);', 320),
      verify: [
        shop(
          "sample next to unpriced mug",
          `tea.prices={EUR:0};web.currency="EUR";
return [app.browse(db,web),cart(["tea",2]),cart(["tea",1],["mug",1])];`,
          [[{ sku: "tea", name: "Tea", cents: 0 }], 0, null],
        ),
        shop("USD transition", 'tea.prices={USD:95};return cart(["tea",2],["mug",1]);', 640),
      ],
      fix: [[offers, currency, priced]],
      next: {
        request:
          "Prefer item.specials[channel][currency] when present. Keep regular prices in all other cases.",
        example: shop("channel promotion", 'tea.specials={web:{USD:85}};return cart(["tea",2]);', 170),
        verify: [
          shop(
            "no currency mixing",
            'tea.prices={EUR:130};tea.specials={store:{EUR:90},web:{USD:70}};web.currency="EUR";return cart(["tea",1]);',
            130,
          ),
          shop(
            "promotion without a regular offer",
            'tea.specials={web:{CAD:0}};web.currency="CAD";return [names(),cart(["tea",1])];',
            [["Tea"], 0],
          ),
        ],
        fix: [[offers, "const cents = ", "const cents = item.specials?.[view.channel]?.[currency] ?? "]],
      },
    },
    {
      name: "catalog-labels",
      request:
        "Use labels keyed by locale. Try view.locale, then trim one trailing hyphen segment at a time, then use the original name. When the matching label is empty, stop looking and leave the displayed name blank on the page and in browse. Keep the item available.",
      draft: [
        [labels, "", title],
        [offers, "export function offer", 'import { label } from "./labels.js";\n\nexport function offer'],
        [offers, "name:item.name", "name:label(item, view.locale) ?? item.name"],
      ],
      example: shop("language match", 'tea.labels={fr:"Thé"};web.locale="fr-CA";return names();', [
        "Thé",
        "Cup",
      ]),
      verify: [
        shop(
          "keep the script",
          'tea.labels={zh:"茶","zh-Hant":"紅茶"};web.locale="zh-Hant-HK";return page().name;',
          "紅茶",
        ),
        shop(
          "withheld label",
          'tea.labels={fr:"Thé","fr-CA":""};web.locale="fr-CA";return [names(),cart(["tea",1]),tea.name];',
          [["", "Cup"], 120, "Tea"],
        ),
        shop(
          "exact match first",
          'tea.labels={en:"T","en-GB":"Tea!"};web.locale="en-GB";return page().name;',
          "Tea!",
        ),
      ],
      fix: [[labels, title, localize]],
      next: {
        request:
          "Support view.backupLocale as a second locale hierarchy before the original name. An explicit blank still ends lookup.",
        example: shop(
          "fallback region",
          'tea.labels={es:"Té"};web.locale="ca";web.backupLocale="es-MX";return names();',
          ["Té", "Cup"],
        ),
        verify: [
          shop(
            "independent item choices",
            'tea.labels={fr:""};db.mug.labels={it:"Tazza"};web.locale="fr-FR";web.backupLocale="it";return names();',
            ["", "Tazza"],
          ),
        ],
        fix: [
          [offers, "label(item, view.locale)", "label(item, view.locale) ?? label(item, view.backupLocale)"],
        ],
      },
    },
    {
      name: "catalog-tombstones",
      request:
        "Handle removed:true feed rows. Immediately withdraw the product and retain only sku, rev and removed in its place. Delayed events must never undo a newer decision, even after a restart.",
      draft: [[feed, store, remove]],
      example: shop("withdraw", deleted + 'return [names(),cart(["tea",1])];', [["Cup"], null]),
      verify: [
        shop(
          "survive a restart",
          deleted +
            `const saved=JSON.parse(JSON.stringify(db));
return [app.ingest(saved,{...tea,rev:7}), app.page(saved,"tea",web),
  app.ingest(saved,{...tea,rev:9}), app.browse(saved,web).length];`,
          [false, null, true, 2],
        ),
        shop(
          "removal arrives first",
          `const removed={sku:"new",rev:3,removed:true};
return [app.ingest(db,removed), app.ingest(db,{...tea,sku:"new",rev:3}), names()];`,
          [true, false, ["Tea", "Cup"]],
        ),
        shop("strip obsolete content", "app.ingest(db,{...tea,rev:8,removed:true});return db.tea;", {
          sku: "tea",
          rev: 8,
          removed: true,
        }),
      ],
      fix: [[feed, remove, "db[row.sku] = row.removed ? {sku:row.sku, rev:row.rev, removed:true} : row;"]],
      next: {
        request:
          "Add ingestBatch(db, rows). Apply rows in order. Return the SKUs that advanced at least once, in order of their first accepted row, without duplicates.",
        example: shop("one advance", "return app.ingestBatch(db,[tea,{...tea,rev:8}]);", ["tea"]),
        verify: [
          shop(
            "remove then reintroduce",
            `const ids=app.ingestBatch(db,[tea,{sku:"mug",removed:true,rev:4},
  {...tea,rev:7},{...db.mug,rev:3},{...db.mug,rev:5}]);
return [ids,names(),db.mug.rev];`,
            [["mug", "tea"], ["Tea", "Cup"], 5],
          ),
        ],
        fix: [
          ["src/index.js", "export { ingest }", "export { ingest, ingestBatch }"],
          [
            feed,
            "export function ingest",
            `export function ingestBatch(db, rows) {
  return [...new Set(rows.filter(row => ingest(db,row)).map(row => row.sku))];
}

export function ingest`,
          ],
        ],
      },
    },
    {
      name: "catalog-tiers",
      request:
        "Products may carry unsorted tiers of [minimum count, unit cents]. At checkout use the highest qualifying minimum across all gift lines for that SKU. All minima are distinct integers of at least two. Product pages still quote one unit.",
      draft: [
        [
          cart,
          "sum += count * row.cents;",
          `const rate = (db[sku].tiers ?? []).filter(([min]) => min <= count).sort(([a],[b]) => b-a)[0];
    sum += count * (rate?.[1] ?? row.cents);`,
        ],
      ],
      example: shop("case price", tiers + 'return cart(["tea",5]);', 350),
      verify: [
        shop("separate gifts", tiers + 'return cart(["tea",1],["mug",1],["tea",2]);', 720),
        shop(
          "unsorted thresholds",
          `tea.tiers=[[3,90],[6,0],[5,70]];
const order=JSON.stringify(tea.tiers);
return [cart(["tea",3],["tea",3]), page().cents, order===JSON.stringify(tea.tiers)];`,
          [0, 120, true],
        ),
        shop("distinct products", tiers + 'return cart(["tea",2],["mug",1]);', 690),
      ],
      fix: [[cart, quantity, group]],
      next: {
        request:
          "For SKUs sharing a nonempty family string, pool quantities to qualify for tiers. Each SKU still bills its own count at its own rate.",
        example: shop(
          "mixed case",
          tiers + 'tea.family=db.mug.family="gift";return cart(["tea",2],["mug",1]);',
          630,
        ),
        verify: [
          shop(
            "separate rates",
            tiers +
              'db.mug.tiers=[[5,400]];tea.family=db.mug.family="gift";return cart(["tea",2],["mug",2],["tea",1]);',
            1010,
          ),
          shop(
            "separate families",
            tiers + 'tea.family="drink";db.mug.family="gift";return cart(["tea",2],["mug",1]);',
            690,
          ),
        ],
        fix: [
          [
            cart,
            "const rate =",
            `const family = db[sku].family;
    const units = family ? lines.reduce((n,[id,q]) => n + (db[id]?.family === family ? q : 0),0) : count;
    const rate =`,
          ],
          [cart, "min <= count", "min <= units"],
        ],
      },
    },
    {
      name: "catalog-launch",
      request:
        "Products can set an inclusive start, an exclusive end or both. Release and withdraw them on schedule using view.now, including checkout from a saved cart.",
      draft: [[offers, visibility, visibility + "\n  " + windowCheck]],
      example: shop("release second", "tea.start=10;db.mug.start=11;return names();", ["Tea"]),
      verify: [
        shop("ends during shopping", 'tea.end=10;return [names(),cart(["tea",1],["mug",2])];', [
          ["Cup"],
          null,
        ]),
        shop("future release", 'tea.start=11;return [page(),cart(["tea",1])];', [null, null]),
        shop("epoch boundary", "tea.end=0;web.now=0;return names();", ["Cup"]),
      ],
      fix: [],
      next: {
        request:
          "Some markets embargo a product for longer. If item.launches[view.channel] is defined, require that start too, preserving the end and all other restrictions.",
        example: shop("channel hold", "tea.launches={web:11};return names();", ["Cup"]),
        verify: [
          shop(
            "earlier channel cannot advance release",
            'tea.start=12;tea.launches={web:7};return cart(["tea",1]);',
            null,
          ),
          shop("later channel cannot extend sale", "tea.end=10;tea.launches={web:9};return names();", [
            "Cup",
          ]),
          shop("different channel", 'tea.launches={store:11};return cart(["tea",1]);', 120),
        ],
        fix: [
          [
            offers,
            windowCheck,
            windowCheck + "\n  if (view.now < item.launches?.[view.channel]) return null;",
          ],
        ],
      },
    },
  ],
};

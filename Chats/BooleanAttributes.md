# Boolean attributes: `customData.booleanAttributes`

Gap 1 from tree-mui's [Chats/TextField.md](../../../custom-elements/tree-mui/Chats/TextField.md#gaps-found-in-the-libraries).

---

## Bruce's Ask

(From tree-mui's TextField chat.)

> Can you start a Chat Folder in truth-sourcer for gap 1?
>
> I'm thinking customData.booleanAttributes is the way I want to go.

## Claude's Proposal

**Status:** proposal only. Nothing in the repo has been changed.

### The bug

TruthSourcer decides how to read an attribute from the **current type of the property** (`#coerce`):

| The property's current value | Attribute `disabled=""` becomes |
|---|---|
| `false` (a boolean) | `true` |
| a number | `Number(…)` |
| anything else, including `undefined` | the string `""` |

The README says why that works: "The property values have to be initialized to non-null values, so that truthSourcer can infer the type." A hand-written class, like the one in the README and `tests/test1.html`, initializes its fields, so it's fine.

**Elements made with el-maker don't.** Their properties get their values from roundabout (`defaultPropVals`, `valIfNull`) a moment *after* the element upgrades. But `attributeChangedCallback` runs *during* the upgrade, for every attribute already in the markup. At that point the property is still `undefined`, so a boolean attribute is read as a string:

```html
<scratch-box disabled>
```

| Step | `host.disabled` |
|---|---|
| Upgrade: `attributeChangedCallback('disabled', null, '')`. The property is `undefined`, so `#coerce` returns the string `""` | `""`, which is **falsy** |
| roundabout applies `valIfNull` / defaults: the property is already set, so it's skipped | stays `""` |

**Measured** in scratch-box's own [Demo1](../../../custom-elements/scratch-box/demo/Demo1.html) (Chromium): the "Write article" box has the `disabled` attribute, but `disabled` is `""` (a string), and the checkbox inside it is **still enabled**. So the bug is live in scratch-box today, not just in tree-mui.

It affects any el-maker element with a boolean source-of-truth attribute that's present in the markup: `disabled` and `required` for anything form-associated (face-up), and tree-mui's `error`, `shrink` and `multiline`.

### The proposal: `customData.booleanAttributes`

Let the element say which attributes are boolean, so the type doesn't have to be guessed:

```JSON
"truthSourcer": {
    "customData": {
        "booleanAttributes": ["disabled", "required"]
    }
}
```

For each name listed:

1. **Attribute → property:** the value is the attribute's **presence**: `newValue !== null`. Whatever the property holds at the time, including `undefined`. This is how HTML itself reads boolean attributes, so `disabled="false"` is `true`, as on a native `<input>`.
2. **Property → attribute:** unchanged. A boolean already sets `""` or removes the attribute. One addition: for a listed name, a truthy non-boolean (`el.disabled = 'yes'`) is treated as `true`, so the attribute never gets a string value.

Names not listed behave as today, so nothing changes for elements that don't use it.

This is what tree-mui's workaround, [shared/TypedTruthSourcer.js](../../../custom-elements/tree-mui/shared/TypedTruthSourcer.js), already does, as a subclass. With this change, that file can be deleted, and tree-mui points `truthSourcer` back at the catalog version.

### Implementation sketch

In [TruthSourcer.js](../TruthSourcer.js):

```js
/** @type {Set<string>} */
#booleanAttributes = new Set();

constructor(hostElement, ctx, initVals) {
    // … as now …
    this.#booleanAttributes = new Set(ctx?.injection?.customData?.booleanAttributes ?? []);
}

attributeChangedCallback(name, oldValue, newValue) {
    if (this.#syncing) return;
    const host = this.#hostRef?.deref();
    if (!host) return;
    const currentValue = host[name];
    const coerced = this.#booleanAttributes.has(name)
        ? newValue !== null
        : this.#coerce(newValue, currentValue);
    if (coerced !== currentValue) {
        this.#syncing = true;
        host[name] = coerced;
        this.#syncing = false;
    }
}
```

and in `#syncPropertyToAttribute`, `!!value` for a listed name before the `switch`. Plus `booleanAttributes?: string[]` on `CustomData` in `types/truth-sourcer/types.d.ts`, which is in the `types` submodule.

That's about 10 lines. Since el-maker includes truth-sourcer as a submodule (`el-maker/truth-sourcer`), every el-maker element gets it once el-maker picks up the new commit.

### Decisions

1. **Must the names also be in `observedAttributes`?** Only observed attributes reach `attributeChangedCallback`. tree-mui gets them observed through withAttrs `sourceOfTruth: true` (roundabout's `ensureObservedAttributes`); scratch-box lists them in `observedAttributes`. **I'd have `onAssigned` add any missing `booleanAttributes` to `observedAttributes`,** so listing a name once is enough. Today `onAssigned` only sets `observedAttributes` when the class has none, so this would also need it to add to an existing list.

2. **Should an absent attribute give `false`?** If `disabled` isn't in the markup, `attributeChangedCallback` never runs for it, and the property stays `undefined` until something else sets it. **I'd seed `false`** for each listed name whose property is still `undefined` and whose attribute is absent, when the feature is created. It's cheap, and `el.disabled === false` matches native elements. It would run before roundabout's defaults, and a `valIfNull: false` would then agree with it.

3. **Numbers, later?** The same bug hits numeric attributes (`max-rows="4"` would become the string `"4"`). A `numberAttributes` list could follow the same pattern if a component needs it. I'd wait for a need. (tree-mui's numeric attributes aren't sources of truth, so they don't go through truth-sourcer.)

4. **The README** would drop "The property values have to be initialized to non-null values" for listed names, and gain a section on `booleanAttributes`, with the el-maker example above.

### Suggested tests

In `tests/`, an element **without** initialized fields (as el-maker makes them):

- `<x-el disabled>` in the markup before the element is defined: `disabled === true` after the upgrade.
- Without the attribute: `disabled === false` (if decision 2 is taken).
- `disabled="false"`: `true`, as in HTML.
- Removing the attribute: `false`. Setting the property to `false` removes it; to `true` adds `disabled=""`.
- A name not listed keeps today's behavior.
- The existing test1 still passes.

A regression check in scratch-box's Demo1 (the disabled "Write article" checkbox should be disabled) would confirm the fix end to end.

### Questions

1. Should `onAssigned` add the listed names to `observedAttributes` (decision 1)?
2. Should an absent attribute be seeded as `false` (decision 2)?
3. Anything else to include in the same change, such as numbers (decision 3)?

## Bruce's Response I

> 1. Should `onAssigned` add the listed names to `observedAttributes` (decision 1)?

Yes.

> 2. Should an absent attribute be seeded as `false` (decision 2)?

Yes.

> 3. Anything else to include in the same change, such as numbers (decision 3)?

Let's do numbers later when a compelling case arises.

Please provide your implementation notes below.

## Claude's Implementation Notes

**Status:** implemented in `el-maker/truth-sourcer` (and its `types` submodule), and tested in Chromium. **Nothing is committed.** No other repo was changed.

### What changed

| File | Change |
|---|---|
| [TruthSourcer.js](../TruthSourcer.js) | `customData.booleanAttributes`, as proposed, plus decisions 1 and 2 |
| [types/truth-sourcer/types.d.ts](../types/truth-sourcer/types.d.ts) | `booleanAttributes?: string[]` on `CustomData` (in the `types` submodule) |
| [README.md](../README.md) | New "Boolean attributes" section. The "initialized to non-null values" restriction now excludes listed names. |
| [tests/test2.html](../tests/test2.html) | New: 16 checks on elements whose properties aren't initialized, as el-maker makes them |
| [tests/test1.html](../tests/test1.html) | Two fixes for failures that were already there (see below) |

In TruthSourcer.js:

1. **Attribute → property** (`attributeChangedCallback`): for a listed name, the value is `newValue !== null`. Other names still go through `#coerce`.
2. **Property → attribute** (`#syncPropertyToAttribute`): for a listed name, the value is turned into a boolean with `!!value` before the `switch`. So `el.required = 'yes'` gives `required=""`, and `''` removes the attribute.
3. **Decision 1, observed** (`onAssigned`): any listed name missing from `observedAttributes` is added. It makes a new array and defines it as an own property of the class, with `Object.defineProperty`. This has two benefits:
   - It never changes a superclass's array.
   - It also works when `observedAttributes` is a `static get` with no setter. Plain assignment would throw there, because modules run in strict mode.

   roundabout's `ensureObservedAttributes` pushes onto the array in place, so it still works after this. The constructor also merges the listed names into its own list, so the property → attribute listeners are set up even if `onAssigned` didn't run. That can happen with a subclassed spawn, because assign-gingerly checks `Object.hasOwn(spawn, 'onAssigned')`.
4. **Decision 2, seeding** (`#seedAbsentBooleans`, run at the end of the constructor): for each listed name, if the property is `undefined` and the attribute is absent, the property is set to `false`. `#syncing` is on while it does this, so it never adds or removes an attribute. Other listeners on the propagator, such as roundabout, still see the change.

Numbers (decision 3) weren't touched.

### Tests

I served the package with `npm run serve` and loaded both test pages in headless Chromium through Playwright.

- **test2.html: all 16 checks pass.** They cover:
  - `observedAttributes` gains the listed names, both for a static field and for a static getter.
  - `<x disabled>` gives `true`, and the absent `required` is seeded as `false`.
  - With no attribute, both properties are `false`, and no attribute is added.
  - `disabled="false"` gives `true`.
  - Removing the attribute gives `false`, and adding it back gives `true`.
  - Setting the property to `true` or `false`, or to a truthy or falsy string, adds or removes the attribute.
  - A name that isn't listed still gets the string `""`.
- **test1.html: was already failing before this change.** I checked by stashing my change. Every assertion failed, but the page still logged "All tests passed!", because `console.assert` doesn't stop the script. There were two causes:
  - `assignFeatures` is async and wasn't awaited, so `define` ran before the feature was installed.
  - `connectedCallback` wasn't forwarded, so `t2`, which has no attributes, never created the feature. The README example does forward it.

  I added the `await` and `'connectedCallback'`, and now all of test1 passes.

  Note that `npm run test` runs Playwright, but the repo has no Playwright config or spec files, so it doesn't run these pages. I ran them with a throwaway script.

### Not done yet

1. **Commit and publish.** This needs a commit in the `types` submodule and one in truth-sourcer, then a bump in el-maker, then a new el-maker on npm.
2. **scratch-box.** It uses el-maker from `node_modules`, so it won't see the fix until el-maker is published. Its [features.json](../../../../custom-elements/scratch-box/features.json) also needs `"booleanAttributes": ["disabled"]` added to the `truthSourcer` `customData`. Then the Demo1 regression check (the disabled "Write article" checkbox) can be run.
3. **tree-mui.** Once el-maker is published, point `truthSourcer.spawn` in `text-field/el-maker.json` back at the catalog version and delete `shared/TypedTruthSourcer.js`. Its `booleanAttributes` list stays as it is.
4. **One behavior to know about:** seeding runs before roundabout's defaults, so it overrides a `valIfNull: true` (or a default of `true`) for a listed name whose attribute is absent. That matches HTML, where a missing boolean attribute means `false`, and no current component does that. But if one ever needs it, the fix would be to seed only when no default is configured.

// @ts-check
/** @import {TruthSourcerProps, AllProps, FeatureSpawnContext, CustomData} from './types/truth-sourcer/types' */
/** @import {FeatureConfig} from './types/assign-gingerly/types' */

/**
 * Custom element feature that manages "source of truth" attributes.
 * Keeps attribute values in sync with their corresponding properties
 * and vice versa.
 * 
 * @implements {TruthSourcerProps}
 */
class TruthSourcer {

    /**
     * Called once by assignFeatures after registration (before define).
     * - customData.observedAttributes: used when the class has none.
     * - customData.booleanAttributes: any name missing from
     *   observedAttributes is added, so listing it once is enough.
     * @param {typeof HTMLElement} ctr - The custom element constructor
     * @param {FeatureConfig} _featureConfig - The feature config
     * @param {string} key
     */
    static async onAssigned(ctr, _featureConfig, key) {
        const customData = /** @type {Partial<CustomData> | undefined} */ (_featureConfig?.customData);
        const observedAttributes = customData?.observedAttributes;
        // @ts-ignore
        if(!ctr.observedAttributes && Array.isArray(observedAttributes)){
            // @ts-ignore
            ctr.observedAttributes = observedAttributes;
        }
        const booleanAttributes = customData?.booleanAttributes;
        if (Array.isArray(booleanAttributes) && booleanAttributes.length > 0) {
            /** @type {string[]} */
            const existing = /** @type {any} */ (ctr).observedAttributes || [];
            const missing = booleanAttributes.filter(n => !existing.includes(n));
            if (missing.length > 0) {
                // A new array, defined as an own property: never mutates a
                // superclass's list, and works when observedAttributes is a getter.
                Object.defineProperty(ctr, 'observedAttributes', {
                    value: [...existing, ...missing],
                    writable: true,
                    enumerable: false,
                    configurable: true,
                });
            }
        }
    }

    /** @type {WeakRef<HTMLElement> | null} */
    #hostRef = null;

    /** @type {string[]} */
    #observedAttributes = [];

    /** @type {AbortController | null} */
    #abortController = null;

    /** @type {EventTarget | null} */
    #hostPropagator = null;

    /** @type {boolean} */
    #syncing = false;

    /**
     * Attributes read by presence, as HTML does (customData.booleanAttributes).
     * @type {Set<string>}
     */
    #booleanAttributes = new Set();

    /**
     * @param {HTMLElement} hostElement
     * @param {FeatureSpawnContext} ctx
     * @param {Partial<TruthSourcerProps>} [initVals]
     */
    constructor(hostElement, ctx, initVals) {
        this.#hostRef = new WeakRef(hostElement);
        const ctor = /** @type {any} */ (hostElement.constructor);
        this.#booleanAttributes = new Set(ctx?.injection?.customData?.booleanAttributes ?? []);
        // Normally onAssigned has already added the boolean names; the union
        // covers the case where it didn't run (e.g. a subclassed spawn).
        this.#observedAttributes = [...new Set([
            ...(ctor.observedAttributes || []),
            ...this.#booleanAttributes,
        ])];

        // Get hostPropagator from shared context (provided by getSharedContext)
        const propagator = ctx?.shared?.hostPropagator;
        if (propagator) {
            this.hostPropagator = propagator;
        }

        if (initVals) {
            if (initVals.hostPropagator) {
                this.hostPropagator = initVals.hostPropagator;
            }
        }

        this.#seedAbsentBooleans(hostElement);
    }

    /**
     * A listed boolean attribute that isn't in the markup never reaches
     * attributeChangedCallback, so its property would stay undefined.
     * Seed it as false, as native elements do. This runs before roundabout's
     * defaults, so a `valIfNull: false` agrees with it.
     * @param {HTMLElement} host
     */
    #seedAbsentBooleans(host) {
        for (const name of this.#booleanAttributes) {
            if (/** @type {any} */ (host)[name] !== undefined) continue;
            if (host.hasAttribute(name)) continue;
            this.#syncing = true;
            /** @type {any} */ (host)[name] = false;
            this.#syncing = false;
        }
    }

    /**
     * The EventTarget the host uses to dispatch property change events.
     * Setting this subscribes TruthSourcer to property change events
     * for all observedAttributes.
     */
    get hostPropagator() {
        return this.#hostPropagator;
    }

    /**
     * @param {EventTarget | null} nv
     */
    set hostPropagator(nv) {
        // Clean up previous listeners
        if (this.#abortController) {
            this.#abortController.abort();
            this.#abortController = null;
        }

        this.#hostPropagator = nv;

        if (nv) {
            this.#abortController = new AbortController();
            const signal = this.#abortController.signal;

            for (const attrName of this.#observedAttributes) {
                nv.addEventListener(attrName, () => {
                    this.#syncPropertyToAttribute(attrName);
                }, { signal });
            }
        }
    }

    /**
     * Called via callbackForwarding from the host element's attributeChangedCallback.
     * Syncs the attribute value into the corresponding property.
     * 
     * @param {string} name - The attribute name
     * @param {string | null} oldValue - Previous attribute value
     * @param {string | null} newValue - New attribute value
     */
    attributeChangedCallback(name, oldValue, newValue) {
        if (this.#syncing) return;

        const host = this.#hostRef?.deref();
        if (!host) return;

        const currentValue = /** @type {any} */ (host)[name];
        const coerced = this.#booleanAttributes.has(name)
            ? newValue !== null // presence, whatever the property holds now
            : this.#coerce(newValue, currentValue);

        if (coerced !== currentValue) {
            this.#syncing = true;
            /** @type {any} */ (host)[name] = coerced;
            this.#syncing = false;
        }
    }

    /**
     * Syncs a property value to its corresponding attribute.
     * @param {string} attrName
     */
    #syncPropertyToAttribute(attrName) {
        if (this.#syncing) return;

        const host = this.#hostRef?.deref();
        if (!host) return;

        let value = /** @type {any} */ (host)[attrName];
        // A listed boolean never gets a string value: el.disabled = 'yes' gives disabled=""
        if (this.#booleanAttributes.has(attrName)) value = !!value;
        this.#syncing = true;

        switch(typeof value){
            case 'boolean':
                if (value) {
                    host.setAttribute(attrName, '');
                } else {
                    host.removeAttribute(attrName);
                }
                break;
            case 'string':
                if (value) {
                    host.setAttribute(attrName, value);
                } else {
                    host.removeAttribute(attrName);
                }
                break;
            default:
                if (value == null) {
                    host.removeAttribute(attrName);
                } else {
                    host.setAttribute(attrName, String(value));
                }
        }

        this.#syncing = false;
    }

    /**
     * Coerces an attribute string value to the appropriate type
     * based on the current property value's type.
     * 
     * @param {string | null} attrValue
     * @param {any} currentValue - Used to infer the target type
     * @returns {any}
     */
    #coerce(attrValue, currentValue) {
        if (attrValue === null) {
            // Attribute removed
            if (typeof currentValue === 'boolean') return false;
            if (typeof currentValue === 'number') return 0;
            return '';
        }

        switch (typeof currentValue) {
            case 'boolean':
                // Presence of attribute = true (standard HTML behavior)
                return true;
            case 'number':
                return Number(attrValue);
            default:
                return attrValue;
        }
    }

    /**
     * Clean up event listeners
     */
    dispose() {
        if (this.#abortController) {
            this.#abortController.abort();
            this.#abortController = null;
        }
        this.#hostRef = null;
        this.#hostPropagator = null;
    }
}

export { TruthSourcer };

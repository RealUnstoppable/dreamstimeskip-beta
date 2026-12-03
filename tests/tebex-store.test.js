/**
 * @jest-environment jsdom
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { jest } from '@jest/globals';
import {
    TEBEX_PACKAGES,
    TEBEX_STORE_URL,
    isValidMinecraftIgn,
    buildTebexPackageUrl,
    launchTebexPackageCheckout,
    renderStoreTebexSpotlight
} from '../js/tebex-store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

describe('Tebex.js Storefront & Cross-Page Integration', () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        delete window.Tebex;
        delete window.__TEBEX_CONFIG__;
        document.body.innerHTML = '';
        document.head.innerHTML = '';
    });

    test('validates Minecraft IGNs and builds package checkout URLs accurately', () => {
        expect(TEBEX_PACKAGES).toHaveLength(5);
        expect(isValidMinecraftIgn('Alex_Warrior')).toBe(true);
        expect(isValidMinecraftIgn('Bad Name!')).toBe(false);
        expect(isValidMinecraftIgn('TooLongUsername12345')).toBe(false);

        expect(buildTebexPackageUrl('champion', 'Alex_Warrior')).toBe(
            `${TEBEX_STORE_URL}/package/champion?ign=Alex_Warrior`
        );
        expect(buildTebexPackageUrl('overlord', '')).toBe(`${TEBEX_STORE_URL}/package/overlord`);
    });

    test('launches Tebex.checkout.init and launch when Tebex.js SDK and basket ident exist', async () => {
        const initMock = jest.fn();
        const launchMock = jest.fn();
        const onMock = jest.fn();
        window.Tebex = {
            checkout: {
                init: initMock,
                launch: launchMock,
                on: onMock
            }
        };

        const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
        const onComplete = jest.fn();

        const res = await launchTebexPackageCheckout({
            packageSlug: 'champion',
            ign: 'Dream_OG',
            ident: 'basket_ident_123',
            onPaymentComplete: onComplete
        });

        expect(res.mode).toBe('embedded');
        expect(res.ident).toBe('basket_ident_123');
        expect(initMock).toHaveBeenCalledWith({
            ident: 'basket_ident_123',
            theme: 'dark',
            closeOnPaymentComplete: false
        });
        expect(onMock).toHaveBeenCalledWith('payment:complete', onComplete);
        expect(launchMock).toHaveBeenCalledTimes(1);
        expect(openSpy).not.toHaveBeenCalled();
        expect(localStorage.getItem('dts_last_ign')).toBe('Dream_OG');
        openSpy.mockRestore();
    });

    test('falls back cleanly to hosted Tebex URL when no basket ident is configured', async () => {
        const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
        const res = await launchTebexPackageCheckout({
            packageSlug: 'vanguard',
            ign: 'Steve_01'
        });

        expect(res.mode).toBe('hosted');
        expect(res.url).toBe('https://dreamstimeskip.tebex.io/package/vanguard?ign=Steve_01');
        expect(openSpy).toHaveBeenCalledWith(
            'https://dreamstimeskip.tebex.io/package/vanguard?ign=Steve_01',
            '_blank',
            'noopener,noreferrer'
        );
        openSpy.mockRestore();
    });

    test('renders interactive Tebex spotlight in store container and updates links when IGN is linked', () => {
        document.body.innerHTML = '<div id="store-tebex-mount"></div>';
        const mount = document.getElementById('store-tebex-mount');
        renderStoreTebexSpotlight(mount);

        expect(mount.querySelectorAll('.tebex-store-card')).toHaveLength(5);

        const ignInput = mount.querySelector('#store-tebex-ign-input');
        const applyBtn = mount.querySelector('#store-tebex-apply-ign');
        ignInput.value = 'Enderman99';
        applyBtn.click();

        const links = mount.querySelectorAll('.store-checkout-btn');
        expect(links[0].href).toContain('ign=Enderman99');
        expect(mount.querySelector('#store-tebex-ign-status').textContent).toContain('Enderman99');
    });

    test('surfaces Tebex storefront scripts, links, and backend webhook/checkout handlers across pages', () => {
        const dtsHtml = fs.readFileSync(path.join(ROOT_DIR, 'dts.html'), 'utf8');
        const storeHtml = fs.readFileSync(path.join(ROOT_DIR, 'store.html'), 'utf8');
        const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
        const accountHtml = fs.readFileSync(path.join(ROOT_DIR, 'account.html'), 'utf8');
        const serverJs = fs.readFileSync(path.join(ROOT_DIR, 'server.js'), 'utf8');
        const functionsJs = fs.readFileSync(path.join(ROOT_DIR, 'functions', 'index.js'), 'utf8');

        expect(dtsHtml).toContain('https://js.tebex.io/v/1.js');
        expect(storeHtml).toContain('https://js.tebex.io/v/1.js');
        expect(storeHtml).toContain('id="tebex-minecraft-store"');
        expect(storeHtml).toContain('id="store-tebex-mount"');
        expect(indexHtml).toContain('id="dts-tebex-store-btn"');
        expect(indexHtml).toContain('dts.html#store');
        expect(accountHtml).toContain('id="billing-tebex-card"');
        expect(accountHtml).toContain('id="billing-mc-ign"');
        expect(serverJs).toContain('/api/tebex/checkout');
        expect(serverJs).toContain('/api/tebex/webhook');
        expect(functionsJs).toContain('exports.createTebexCheckout');
        expect(functionsJs).toContain('exports.tebexWebhook');
    });
});

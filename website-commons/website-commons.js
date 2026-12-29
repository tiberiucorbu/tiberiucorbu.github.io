import '/website-commons/lang.js';
import '/components/lang-picker/lang-picker.js';
import '/components/toast/toast.js';

const toast = document.createElement('tc-toast-manager');
document.body.appendChild(toast);

// Ensure every page exposes Privacy Policy, Impressum (§ 18 MStV), Third-Party Licenses,
// and a compact global language picker if the page doesn't already mount one.
function ensureLegalBar() {
    if (!document.body) return;
    const mountLangPicker = (container) => {
        if (!container || document.querySelector('tc-lang-picker')) return;
        const picker = document.createElement('tc-lang-picker');
        picker.setAttribute('compact', '');
        container.appendChild(picker);
    };
    const existingPrivacy = document.querySelector('a[href="/privacy.html"]');
    if (existingPrivacy) {
        const container = existingPrivacy.parentElement;
        if (container && !container.querySelector('a[href="/licenses.html"]')) {
            const lic = document.createElement('a');
            lic.href = '/licenses.html';
            lic.textContent = 'Licenses';
            lic.style.cssText = existingPrivacy.style.cssText || 'color:#aaa;text-decoration:none;';
            container.appendChild(lic);
        }
        mountLangPicker(container);
        return;
    }
    const bar = document.createElement('div');
    bar.setAttribute('role', 'contentinfo');
    bar.style.cssText = 'position:fixed;bottom:4px;right:6px;font-size:11px;gap:10px;display:flex;align-items:center;z-index:9999;background:rgba(0,0,0,0.65);padding:2px 8px;border-radius:4px;backdrop-filter:blur(4px);font-family:system-ui,sans-serif;';
    for (const [href, text] of [['/privacy.html', 'Privacy Policy'], ['/impressum.html', 'Impressum'], ['/licenses.html', 'Licenses']]) {
        const a = document.createElement('a');
        a.href = href;
        a.textContent = text;
        a.style.cssText = 'color:#ccc;text-decoration:none;';
        bar.appendChild(a);
    }
    mountLangPicker(bar);
    document.body.appendChild(bar);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureLegalBar, {once: true});
} else {
    ensureLegalBar();
}

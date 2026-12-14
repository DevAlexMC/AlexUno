import { changePanel, database, revokeSession } from '../utils.js';
import { checkAuthorization, selectedAccount, showAuthorizationStatus } from '../utils/authorization.js';
import { notify } from '../utils/toast.js';
export default class Authorization {
    static id = 'authorization';
    init() {
        const logout = document.querySelector('#light-auth-logout');
        let busy = false;
        let polling = false;
        logout.addEventListener('click', async () => {
            if (busy)
                return;
            busy = true;
            logout.disabled = true;

            try {
                localStorage.setItem('light-auth-force-login', '1');
                const db = new database();
                const cfg = await db.readData('configClient');
                if (cfg?.account_selected) {
                    await db.deleteData('accounts', cfg.account_selected);
                    cfg.account_selected = null;
                    await db.updateData('configClient', cfg);
                }

                window.dispatchEvent(new Event('light-accounts-changed'));
                await changePanel('login');
            }
            catch (_) {
                notify('No se pudo cerrar sesión.', 'error');
            }
            finally {
                busy = false;
                logout.disabled = false;

            }
        });
        setInterval(async () => { if (busy || polling || !document.querySelector('.panel.authorization.active'))
            return; polling = true; try {
            const account = await selectedAccount();
            const result = await checkAuthorization();
            if (busy || !document.querySelector('.panel.authorization.active'))
                return;
            if (result.reason === 'banned')
                await revokeSession(result, account);
            else if (result.allowed) {
                window.lightOpenInstancesPending = true;
                await changePanel('home', result);
            }
            else
                showAuthorizationStatus(result, await selectedAccount());
        }
        finally {
            polling = false;
        } }, 3000);
    }
}

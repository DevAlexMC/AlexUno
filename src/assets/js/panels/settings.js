/**
 * @author DevAlex
 * @license CC-BY-NC 4.0 - https://creativecommons.org/licenses/by-nc/4.0
 */
import { skin2D } from "../utils/skin.js";
import { notify } from '../utils/toast.js';
import { logoutActiveAccount, changePanel, accountSelect, database, Slider, config, popup, appdata, setBackground, pkg } from '../utils.js';
const { ipcRenderer } = require('electron');
const os = require('os');
class Settings {
    static id = "settings";
    async init(config) {
        this.config = config;
        this.db = new database();
        this.navBTN();
        document.querySelectorAll(".v75-close").forEach(button => button.onclick = () => document.getElementById("save").click());
        document.getElementById("v69-version").textContent = pkg.version || "—";
        document.getElementById('v66-copy-system').onclick = () => {
            require('electron').clipboard.writeText('https://discord.gg/dmk2Etcz3m');
            document.getElementById('v66-support-status').textContent = 'Enlace copiado.';
        };
        this.accounts();
        this.ram();
        this.profileSummary();
        this.appearancePanel();
    }
    navBTN() {
        document.querySelector('.settings-tabs').addEventListener('click', e => {
            const tab = e.target.closest('.settings-tab');
            if (tab) {
                let id = tab.id;
                let activeSettingsBTN = document.querySelector('.active-tab');
                let activeContainerSettings = document.querySelector('.active-panel');
                if (activeSettingsBTN)
                    activeSettingsBTN.classList.remove('active-tab');
                tab.classList.add('active-tab');
                if (activeContainerSettings)
                    activeContainerSettings.classList.remove('active-panel');
                document.getElementById(`${id}-tab`)?.classList.add('active-panel');
                if (id === 'java')
                    document.getElementById('light-ram-range')?.dispatchEvent(new Event('input'));
                if (id === 'account') {
                    this.accountsExpanded = false;
                    void this.renderAccounts();
                    void this.profileSummary();
                }
            }
        });
        const saveBtn = document.querySelector('#save.settings-close-btn');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                // Keep the current tab intact until navigation commits.
                // Resetting to Accounts here resized the visible modal during authorization.
                changePanel('home');
            });
        }
    }
    accounts() {
        const feedback = document.getElementById('light-account-feedback');
        const list = document.getElementById('light-account-cards');
        const addButton = document.getElementById('light-add-account');
        document.getElementById('v77-logout')?.addEventListener('click', logoutActiveAccount);
        addButton?.addEventListener('click', async () => {
            if (addButton.disabled || window.lightMicrosoftLoginPending)
                return;
            window.lightMicrosoftLoginPending = true;
            addButton.disabled = true;
            if (feedback)
                feedback.textContent = 'Abriendo Microsoft...';
            try {
                const connection = await ipcRenderer.invoke('Microsoft-window', this.config.client_id);
                if (!connection || connection === 'cancel') {
                    if (feedback)
                        feedback.textContent = 'Inicio de sesión cancelado.';
                    return;
                }
                if (connection.error)
                    throw new Error('Microsoft no completó la autenticación. Inténtalo más tarde.');
                if (!connection.name && !connection.profile?.name)
                    throw new Error('Microsoft no devolvió un perfil de Minecraft Java válido.');
                if (!connection.name && connection.profile?.name)
                    connection.name = connection.profile.name;
                const existing = await this.db.readAllData('accounts') || [];
                const duplicate = existing.find(a => String(a.uuid || a.id || a.name).toLowerCase() === String(connection.uuid || connection.id || connection.name).toLowerCase());
                const account = duplicate ? { ...duplicate, ...connection, ID: duplicate.ID } : await this.db.createData('accounts', connection);
                if (duplicate)
                    await this.db.updateData('accounts', account, account.ID);
                const cfg = await this.setInstance(account);
                cfg.account_selected = account.ID;
                await this.db.updateData('configClient', cfg);
                await changePanel('settings');
                await accountSelect(account);
                await this.renderAccounts();
                await this.profileSummary();
                await this.refreshSkinPlayerName();
                window.dispatchEvent(new Event('light-accounts-changed'));
                if (feedback)
                    feedback.textContent = `Cuenta ${account.name || 'Microsoft'} añadida y seleccionada.`;
                window.dispatchEvent(new Event('instances-updated'));
            }
            catch (error) {
                console.error('Microsoft:', error);
                if (feedback)
                    feedback.textContent = error.message || 'Error al añadir la cuenta.';
            }
            finally {
                addButton.disabled = false;
                window.lightMicrosoftLoginPending = false;
            }
        });
        list?.addEventListener('click', async (event) => {
            const button = event.target.closest('[data-account-action]');
            if (!button || button.disabled)
                return;
            const action = button.dataset.accountAction;
            const id = button.dataset.accountId;
            if (!id)
                return;
            if (action === 'remove' && (window.lightInstanceInstalling || window.lightInstanceRunning)) {
                notify(window.lightInstanceRunning
                    ? 'No puedes cerrar sesión mientras Minecraft está abierto.'
                    : 'No puedes cerrar sesión mientras se instala una instancia.', 'warning');
                return;
            }
            button.disabled = true;
            try {
                if (action === 'remove') {
                    await this.db.deleteData('accounts', id);
                    const cfg = await this.db.readData('configClient') || {};
                    if (String(cfg.account_selected) === id) {
                        const remaining = await this.db.readAllData('accounts') || [];
                        cfg.account_selected = remaining[0]?.ID || null;
                        if (remaining[0]) {
                            const adjusted = await this.setInstance(remaining[0]);
                            cfg.instance_selct = adjusted.instance_selct;
                            await accountSelect(remaining[0]);
                        }
                        await this.db.updateData('configClient', cfg);
                        if (remaining.length)
                            await changePanel('settings');
                        if (!remaining.length) {
                            await this.renderAccounts();
                            await this.profileSummary();
                            document.querySelectorAll('.login-tabs').forEach(tab => {
                                tab.style.display = 'none';
                            });
                            const loginSelect = document.querySelector('.login-select');
                            if (loginSelect)
                                loginSelect.style.display = 'block';
                            window.dispatchEvent(new Event('light-accounts-changed'));
                            changePanel('login');
                            return;
                        }
                    }
                    if (feedback)
                        feedback.textContent = 'Sesión cerrada en el launcher.';
                }
                else if (action === 'select') {
                    if (this.accountSwitchPending) return;
                    this.accountSwitchPending = true;
                    const account = await this.db.readData('accounts', id);
                    if (!account)
                        throw new Error('No se encontró la cuenta.');
                    const cfg = await this.setInstance(account);
                    cfg.account_selected = account.ID;
                    await this.db.updateData('configClient', cfg);
                    await changePanel('settings');
                    await accountSelect(account);
                    this.accountsExpanded = false;
                    if (feedback)
                        feedback.textContent = `Cuenta ${account.name || 'Microsoft'} seleccionada.`;
                    window.dispatchEvent(new Event('instances-updated'));
                }
                await this.renderAccounts();
                await this.profileSummary();
            }
            catch (error) {
                console.error(error);
                if (feedback)
                    feedback.textContent = error.message || 'No se pudo actualizar la cuenta.';
            }
            finally {
                button.disabled = false;
                if (action === 'select') this.accountSwitchPending = false;
            }
        });
        window.addEventListener('light-accounts-changed-selection', () => { void this.refreshSkinPlayerName(); });
        window.addEventListener('light-accounts-changed', () => {
            void this.renderAccounts().then(() => this.refreshSkinPlayerName());
            void this.profileSummary();
        });
        void this.renderAccounts().then(() => this.refreshSkinPlayerName());
    }
    async renderAccounts() {
        const list = document.getElementById('light-account-cards');
        if (!list)
            return;
        const cfg = await this.db.readData('configClient') || {};
        const storedAccounts = await this.db.readAllData('accounts') || [];
        const selectedExists = storedAccounts.some(a => String(a.ID) === String(cfg.account_selected));
        if (!selectedExists && storedAccounts.length && localStorage.getItem('light-auth-force-login') !== '1' && localStorage.getItem('light-auth-return-to-login') !== '1') {
            const restored = storedAccounts[0];
            cfg.account_selected = restored.ID;
            await this.db.updateData('configClient', cfg);
            await accountSelect(restored);
            window.dispatchEvent(new Event('light-accounts-changed-selection'));
        }
        const seenAccounts = new Set();
        const accounts = storedAccounts.filter(account => {
            const identity = String(account.uuid || account.profile?.id || account.id || account.name || account.ID).replace(/-/g, '').toLowerCase();
            if (seenAccounts.has(identity))
                return false;
            seenAccounts.add(identity);
            return true;
        });
        list.replaceChildren();
        const currentList = document.getElementById("light-account-current");
        currentList.replaceChildren();
        if (!accounts.length) {
            const empty = document.createElement('p');
            empty.className = 'light-empty-accounts';
            empty.textContent = 'Todavía no tienes cuentas. Pulsa «Añadir cuenta Microsoft» para comenzar.';
            list.append(empty);
        }
        for (const account of accounts) {
            const active = String(cfg.account_selected) === String(account.ID);
            const card = document.createElement(active ? 'article' : 'button');
            if (!active) { card.type = 'button'; card.dataset.accountAction = 'select'; card.dataset.accountId = account.ID; }
            card.className = `light-account-row light-account-tile${active ? ' is-selected' : ''}`;
            const identity = account.uuid || account.profile?.id || account.id || '';
            const avatarColumn = document.createElement('div');
            avatarColumn.className = 'light-account-avatar-column';
            const avatar = document.createElement('img');
            avatar.className = 'light-account-skin-head';
            avatar.alt = `Avatar de ${account.name || 'Minecraft'}`;
            avatar.src = 'assets/images/default/steve-skin.png';
            const key = String(account.uuid || account.id || account.name || account.ID || '');
            const texture = localStorage.getItem('hexa-sidebar-skin:' + key) || account.profile?.skins?.[0]?.base64 || account.profile?.skins?.[0]?.url;
            void (async () => {
                try { avatar.src = await new skin2D().creatBustTexture(texture || 'assets/images/default/steve-skin.png'); }
                catch (_) { avatar.src = await new skin2D().creatBustTexture('assets/images/default/steve-skin.png'); }
            })().catch(console.warn);
            const code = document.createElement('span');
            code.className = 'light-account-code';
            code.textContent = identity ? String(identity) : 'Sin UUID disponible';
            code.title = identity ? `UUID: ${identity}` : 'No se encontró UUID de Minecraft';
            avatarColumn.append(avatar);
            const info = document.createElement('div');
            info.className = 'light-account-info';
            const name = document.createElement('strong');
            name.textContent = account.name || 'Cuenta Microsoft';
            info.append(name);
            const status = document.createElement('span');
            status.className = active ? 'v77-active-status' : 'v81-inactive-status';
            status.textContent = active ? 'Cuenta activa' : 'Cuenta inactiva';
            info.append(status);
            card.append(avatarColumn, info, code);
            (active ? currentList : list).append(card);
        }
        const activeCard = currentList.querySelector('.is-selected');
        const hasOthers = !!activeCard && list.querySelector('[data-account-action="select"]') !== null;
        if (!hasOthers) this.accountsExpanded = false;
        list.classList.toggle('v82-side-accounts', hasOthers);
        list.hidden = hasOthers ? !this.accountsExpanded : !!activeCard;
        if (hasOthers) {
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = 'v81-account-toggle';
            toggle.setAttribute('aria-controls', list.id);
            toggle.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
            const sync = () => {
                toggle.setAttribute('aria-expanded', String(!!this.accountsExpanded));
                toggle.setAttribute('aria-label', this.accountsExpanded ? 'Ocultar otras cuentas' : 'Mostrar otras cuentas');
                list.hidden = !this.accountsExpanded;
            };
            toggle.addEventListener('click', () => { this.accountsExpanded = !this.accountsExpanded; sync(); });
            activeCard.append(toggle);
            sync();
        }

    }
    async setInstance(auth) {
        let configClient = await this.db.readData('configClient') || {};
        let instanceSelect = configClient.instance_selct;
        let instancesList = await config.getInstanceList();
        for (let instance of instancesList) {
            if (instance.whitelistActive) {
                let whitelist = (instance.whitelist || []).find(whitelist => whitelist == auth.name);
                if (whitelist !== auth.name) {
                    if (instance.name == instanceSelect) {
                        let newInstanceSelect = instancesList.find(i => i.whitelistActive == false);
                        if (newInstanceSelect) {
                            configClient.instance_selct = newInstanceSelect.name;

                        }
                    }
                }
            }
        }
        return configClient;
    }
    async ram() {
        const slider = document.getElementById('light-ram-range');
        const close = document.getElementById('v74-close');
        if (close) close.onclick = () => document.getElementById('save')?.click();
        const value = document.getElementById('light-ram-value');
        const number = document.getElementById('light-ram-number');
        const toggle = document.getElementById('light-ram-toggle');
        const ticks = document.getElementById('light-ram-ticks');
        const minLabel = document.getElementById('light-ram-min-label');
        const maxLabel = document.getElementById('light-ram-max-label');
        const save = document.getElementById('light-ram-save');
        const feedback = document.getElementById('light-ram-feedback');
        const recommendation = document.getElementById('light-ram-recommendation');
        const totalLabel = document.getElementById('total-ram');
        const freeLabel = document.getElementById('free-ram');
        if (!slider || !save || !feedback)
            return;
        save.disabled = true;
        const totalGB = os.totalmem() / (1024 ** 3);
        const minMB = 512;
        const stepMB = 32;
        const maxMB = Math.max(minMB, Math.floor(totalGB * 1024 / stepMB) * stepMB);
        const clamp = mb => Math.max(minMB, Math.min(maxMB, Math.round(mb / stepMB) * stepMB));
        slider.min = String(minMB);
        slider.max = String(maxMB);
        slider.step = String(stepMB);
        if (number) {
            number.min = String(minMB);
            number.max = String(maxMB);
            number.step = String(stepMB);
        }
        if (minLabel)
            minLabel.textContent = `${minMB} MB`;
        if (maxLabel)
            maxLabel.textContent = `${totalGB.toFixed(1)} GB`;
        const ensureRamTicks = () => {
            if (!ticks)
                return;
            const count = Math.min(6, Math.max(2, Math.floor((maxMB - minMB) / stepMB) + 1));
            if (ticks.children.length === count)
                return;
            ticks.replaceChildren();
            for (let i = 0; i < count; i++) {
                const mark = document.createElement('span');
                mark.style.left = `${i / (count - 1) * 100}%`;
                ticks.appendChild(mark);
            }
        };
        ensureRamTicks();
        if (totalLabel)
            totalLabel.textContent = `${totalGB.toFixed(1)} GB`;
        const refreshFree = () => {
            if (freeLabel)
                freeLabel.textContent = `${(os.freemem() / (1024 ** 3)).toFixed(1)} GB`;
        };
        refreshFree();
        const current = await this.db.readData('configClient') || {};
        const rpcToggle = document.getElementById('light-rpc-enabled');
        rpcToggle.checked = current.launcher_config?.discord_rpc !== false;
        ipcRenderer.send('light-rpc-preference', rpcToggle.checked);
        const translateRPC = () => { const en = document.documentElement.lang === 'en'; document.getElementById('light-rpc-description').textContent = en ? 'Show your Light Client activity on Discord.' : 'Muestra tu actividad de Light Client en Discord.'; document.getElementById('light-rpc-label').textContent = en ? 'Show activity on Discord' : 'Mostrar actividad en Discord'; };
        translateRPC();
        new MutationObserver(translateRPC).observe(document.documentElement, {attributes:true, attributeFilter:['lang']});
        const cacheButton = document.getElementById('v98-cache');
        cacheButton.onclick = async () => {
            if (cacheButton.disabled) return;
            cacheButton.disabled = true;
            try {
                await ipcRenderer.invoke('light-clear-web-cache');
                notify(document.documentElement.lang === 'en' ? 'Web cache cleared.' : 'Caché web eliminada.', 'success');
            } catch (e) {
                notify(document.documentElement.lang === 'en' ? 'Could not clear web cache.' : 'No se pudo limpiar la caché.', 'error');
            } finally { cacheButton.disabled = false; }
        };
        const minInput = document.getElementById('v75-min-ram');
        const downloads = document.getElementById('v76-downloads');
        const width = document.getElementById('v76-width');
        const height = document.getElementById('v76-height');
        minInput.value = String(Math.max(512, Math.round((current.java_config?.java_memory?.min || 1)*1024)));
        downloads.value = current.launcher_config?.download_multi || 5;
        width.value = current.game_config?.screen_size?.width || 854;
        height.value = current.game_config?.screen_size?.height || 480;
        const savedGB = Number(current.java_config?.java_memory?.max);
        const initialMB = Number.isFinite(savedGB) && savedGB > 0 ? savedGB * 1024 : 2048;
        slider.value = String(clamp(initialMB));
        if (toggle)
            toggle.checked = true;
        const updateLabel = () => {
            ensureRamTicks();
            const chosenMB = Number(slider.value);
            minInput.max = String(chosenMB);
            if (Number(minInput.value) > chosenMB) minInput.value = String(chosenMB);
            if (value)
                value.textContent = `${(chosenMB / 1024).toFixed(1)} GiB`;
            if (number && document.activeElement !== number)
                number.value = String(chosenMB);
            const progress = maxMB === minMB ? 100 : (chosenMB - minMB) / (maxMB - minMB) * 100;
            slider.parentElement.style.setProperty('--ram-progress', `${progress}%`);
            if (ticks) {
                ticks.querySelectorAll('span').forEach((mark, index, marks) => {
                    const markProgress = marks.length <= 1 ? 0 : index / (marks.length - 1) * 100;
                    mark.classList.toggle('light-ram-tick-active', markProgress <= progress + 0.001);
                    const distancePx = Math.abs(markProgress - progress) / 100 * Math.max(0, ticks.clientWidth);
                    mark.classList.toggle('light-ram-tick-under-thumb', distancePx < 10);
                });
            }
            if (recommendation) {
                const remainingGB = totalGB - chosenMB / 1024;
                recommendation.textContent = remainingGB < 2
                    ? '⚠️ Esta asignación deja menos de 2 GB para Windows y otras aplicaciones.'
                    : '';
            }
        };
        slider.addEventListener('input', updateLabel);
        if (number)
            number.addEventListener('change', () => {
                const raw = Number(number.value);
                slider.value = String(clamp(Number.isFinite(raw) ? raw : minMB));
                number.value = slider.value;
                updateLabel();
            });
        if (toggle)
            toggle.addEventListener('change', () => {
                slider.disabled = !toggle.checked;
                if (number)
                    number.disabled = !toggle.checked;
                syncSave();
                slider.closest('.light-modrinth-ram')?.classList.toggle('light-ram-disabled', !toggle.checked);
                feedback.textContent = toggle.checked ? '' : 'Activa la edición para cambiar la RAM. La configuración guardada no cambia.';
            });
        updateLabel();
        const fields = [slider, minInput, number, downloads, width, height, rpcToggle].filter(Boolean);
        const snapshot = () => JSON.stringify([... [slider, minInput, downloads, width, height].map(el => Number(el.value)), rpcToggle.checked]);
        let baseline = snapshot();
        let saving = false;
        const syncSave = () => {
            const rpcChanged = rpcToggle.checked !== JSON.parse(baseline)[5];
            save.disabled = saving || (!rpcChanged && ((toggle && !toggle.checked) || snapshot() === baseline || !fields.every(el => el.checkValidity())));
        };
        for (const field of fields) {
            field.addEventListener('input', syncSave);
            field.addEventListener('change', syncSave);
        }
        syncSave();
        save.onclick = async () => {
            if (save.disabled || saving) return;
            const rpcChanged = rpcToggle.checked !== JSON.parse(baseline)[5];
            if (rpcChanged && (window.lightInstanceInstalling || window.lightInstanceRunning || snapshot() === JSON.stringify([...JSON.parse(baseline).slice(0, 5), rpcToggle.checked]))) {
                saving = true;
                const preference = rpcToggle.checked;
                syncSave();
                try {
                    const data = await this.db.readData('configClient') || {};
                    data.launcher_config = { ...data.launcher_config, discord_rpc: preference };
                    await this.db.updateData('configClient', data);
                    baseline = JSON.stringify([...JSON.parse(baseline).slice(0, 5), preference]);
                    ipcRenderer.send('light-rpc-preference', preference);
                    const en = document.documentElement.lang === 'en';
                    feedback.textContent = en ? 'Discord preference saved.' : 'Preferencia de Discord guardada.';
                    notify(feedback.textContent, 'success');
                } catch (error) {
                    console.error(error);
                    notify(document.documentElement.lang === 'en' ? 'Could not save Discord preference.' : 'No se pudo guardar la preferencia de Discord.', 'error');
                } finally { saving = false; syncSave(); }
                return;
            }
            const chosenMB = Number(slider.value);
            if (!Number.isFinite(chosenMB) || chosenMB < minMB || chosenMB > maxMB) {
                feedback.textContent = 'Selecciona una cantidad de RAM válida.';
                return;
            }
            saving = true;
            syncSave();
            try {
                const data = await this.db.readData('configClient') || {};
                data.java_config ||= {};
                const max = chosenMB / 1024;
                const min = Number(minInput.value) / 1024;
                if (!minInput.checkValidity() || !downloads.checkValidity() || !width.checkValidity() || !height.checkValidity() || ![min, Number(downloads.value), Number(width.value), Number(height.value)].every(n => Number.isFinite(n) && n > 0) || min > max) { feedback.textContent = 'Revisa los valores de configuración.'; return; }
                data.launcher_config = { download_multi: 5, theme: 'auto', closeLauncher: 'close-launcher', intelEnabledMac: true, ...data.launcher_config, download_multi: Number(downloads.value), discord_rpc: rpcToggle.checked };
                data.game_config = { ...data.game_config, screen_size: { width: Number(width.value), height: Number(height.value) } };
                data.java_config.java_memory = { min, max };
                const committed = JSON.stringify([chosenMB, min * 1024, data.launcher_config.download_multi, data.game_config.screen_size.width, data.game_config.screen_size.height, rpcToggle.checked]);
                await this.db.updateData('configClient', data);
                baseline = committed;
                ipcRenderer.send('light-rpc-preference', data.launcher_config.discord_rpc);
                refreshFree();
                feedback.textContent = `Guardado: ${chosenMB} MB para Minecraft. Se aplicará en el próximo inicio del juego.`;
                notify(`RAM guardada: ${chosenMB} MB`, 'success');
            }
            catch (err) {
                console.error('Error guardando RAM:', err);
                feedback.textContent = 'No se pudo guardar la RAM. Revisa la consola.';
                notify('No se pudo guardar la RAM.', 'error');
            } finally {
                saving = false;
                syncSave();
            }
        };
    }
    async javaPath() {
        let javaPathText = document.querySelector(".java-path-txt");
        javaPathText.textContent = `${await appdata()}/${process.platform == 'darwin' ? this.config.dataDirectory : `.${this.config.dataDirectory}`}/runtime`;
        let configClient = await this.db.readData('configClient');
        let javaPath = configClient?.java_config?.java_path || 'Usar la versión de java incluida con el launcher';
        let javaPathInputTxt = document.querySelector(".java-path-input-text");
        let javaPathInputFile = document.querySelector(".java-path-input-file");
        javaPathInputTxt.value = javaPath;
        document.querySelector(".java-path-set").addEventListener("click", async () => {
            javaPathInputFile.value = '';
            javaPathInputFile.click();
            await new Promise((resolve) => {
                let interval;
                interval = setInterval(() => {
                    if (javaPathInputFile.value != '')
                        resolve(clearInterval(interval));
                }, 100);
            });
            if (javaPathInputFile.value.replace(".exe", '').endsWith("java") || javaPathInputFile.value.replace(".exe", '').endsWith("javaw")) {
                let configClient = await this.db.readData('configClient');
                let file = javaPathInputFile.files[0].path;
                javaPathInputTxt.value = file;
                configClient.java_config.java_path = file;
                await this.db.updateData('configClient', configClient);
            }
            else
                alert("El nombre del archivo debe ser java o javaw");
        });
        document.querySelector(".java-path-reset").addEventListener("click", async () => {
            let configClient = await this.db.readData('configClient');
            javaPathInputTxt.value = 'Usar la versión de java incluida con el launcher';
            configClient.java_config.java_path = null;
            await this.db.updateData('configClient', configClient);
        });
    }
    async launcher() {
        let configClient = await this.db.readData('configClient');
        let closeBox = document.querySelector(".close-box");
        let closeLauncher = configClient?.launcher_config?.closeLauncher || "close-launcher";
        if (closeLauncher == "close-launcher") {
            document.querySelector('.close-launcher').classList.add('active-close');
        }
        else if (closeLauncher == "close-all") {
            document.querySelector('.close-all').classList.add('active-close');
        }
        else if (closeLauncher == "close-none") {
            document.querySelector('.close-none').classList.add('active-close');
        }
        closeBox.addEventListener("click", async (e) => {
            if (e.target.classList.contains('close-btn')) {
                let activeClose = document.querySelector('.active-close');
                if (e.target.classList.contains('active-close'))
                    return;
                activeClose?.classList.toggle('active-close');
                let configClient = await this.db.readData('configClient');
                if (e.target.classList.contains('close-launcher')) {
                    e.target.classList.toggle('active-close');
                    configClient.launcher_config.closeLauncher = "close-launcher";
                    await this.db.updateData('configClient', configClient);
                }
                else if (e.target.classList.contains('close-all')) {
                    e.target.classList.toggle('active-close');
                    configClient.launcher_config.closeLauncher = "close-all";
                    await this.db.updateData('configClient', configClient);
                }
                else if (e.target.classList.contains('close-none')) {
                    e.target.classList.toggle('active-close');
                    configClient.launcher_config.closeLauncher = "close-none";
                    await this.db.updateData('configClient', configClient);
                }
            }
        });
    }
    async profileSummary() {
        try {
            const cfg = await this.db.readData('configClient') || {};
            const account = await this.db.readData('accounts', cfg.account_selected);
            const name = document.getElementById('light-profile-name');
            if (name)
                name.textContent = account?.name || 'Sin cuenta seleccionada';
            const type = document.getElementById('light-profile-type');
            if (type)
                type.textContent = account ? 'Minecraft · Microsoft · Cuenta activa' : 'Añade una cuenta Microsoft para jugar';
            const avatar = document.getElementById('light-profile-avatar');
            if (avatar)
                avatar.textContent = (account?.name || 'M').slice(0, 1).toUpperCase();
        }
        catch (err) {
            console.warn('Perfil:', err);
        }
    }
    async premiumAccount() {
        const cfg = await this.db.readData('configClient') || {};
        return this.db.readData('accounts', cfg.account_selected);
    }
    async premiumRequest(action, payload = {}) {
        const account = await this.premiumAccount();
        const token = account?.access_token || account?.accessToken || account?.minecraft?.access_token || account?.minecraft?.accessToken;
        if (!token || typeof token !== 'string')
            throw new Error('La cuenta seleccionada no tiene una sesión de Minecraft válida. Vuelve a iniciar sesión con Microsoft.');
        return ipcRenderer.invoke('light-minecraft-profile', { action, token, ...payload });
    }
    async refreshSkinPlayerName() {
        const label = document.getElementById('light-preview-player-name');
        if (!label)
            return;
        try {
            const account = await this.premiumAccount();
            label.textContent = account?.name || account?.profile?.name || 'Jugador';
        }
        catch (error) {
            console.warn('No se pudo actualizar el nombre de Skins:', error);
        }
    }
    async appearancePanel() {
        const file = document.getElementById('light-skin-file');
        document.getElementById('v76-choose-png').onclick = () => file.click();
        const stage = document.getElementById('light-character-stage');
        const canvas = document.getElementById('light-skin-canvas');
        const status = document.getElementById('light-appearance-status');
        const model = document.getElementById('light-skin-model');
        const play = document.getElementById('light-animation-toggle');
        if (!file || !stage || !canvas || !status || !model)
            return;
        let skinview3d;
        try {
            if (!window.skinview3d?.SkinViewer) {
                await new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    const isDev = /\/src\/launcher\.html$/i.test(new URL(document.baseURI).pathname);
                    script.src = new URL(isDev ? '../node_modules/skinview3d/bundles/skinview3d.bundle.js' : 'assets/js/lib/skinview3d.bundle.js', document.baseURI).href;
                    script.onload = resolve;
                    script.onerror = () => reject(new Error('No se pudo cargar el bundle local de skinview3d'));
                    document.head.appendChild(script);
                });
            }
            skinview3d = window.skinview3d;
            if (!skinview3d?.SkinViewer) throw new Error('SkinViewer no disponible');
        } catch (err) {
            status.textContent = 'No se pudo cargar el visor 3D. Revisa la instalación del launcher.';
            console.error('skinview3d:', err);
            return;
        }
        const viewer = new skinview3d.SkinViewer({ canvas, width: 320, height: 440 });
        viewer.zoom = 1.12;
        viewer.fov = 70;
        viewer.camera.position.set(20, 6.9, 34);
        viewer.controls.target.set(0, 1.9, 0);
        viewer.camera.lookAt(0, 1.9, 0);
        viewer.controls.enableRotate = true;
        viewer.controls.enableZoom = true;
        viewer.controls.minDistance = 30;
        viewer.controls.maxDistance = 43;
        viewer.controls.enablePan = false;
        viewer.animation = null;
        let walking = false, selectedFile = null;
        let savedModel = 'classic', activeSkinBlob = null, loadingProfile = false;
        let skinObjectUrl = null, capeLoadSerial = 0;
        const updateCanvasSize = () => {
            const width = Math.max(180, Math.round(stage.clientWidth));
            const height = Math.max(240, Math.round(stage.clientHeight));
            viewer.setSize(width, height);
        };
        updateCanvasSize();
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateCanvasSize) : null;
        observer?.observe(stage);
        const oldViewer = this._lightSkinViewer;
        if (oldViewer) {
            try {
                oldViewer.dispose();
            }
            catch (_) { }
        }
        this._lightSkinViewer = viewer;
        play?.addEventListener('click', () => {
            walking = !walking;
            viewer.animation = walking ? new skinview3d.WalkingAnimation() : null;

            play.title = walking ? 'Pausar' : 'Reproducir';
            play.setAttribute('aria-label', play.title);
            play.setAttribute('aria-pressed', String(walking));
        });
        void this.refreshSkinPlayerName();
        const loadSkinBlob = async (blob) => {
            if (!blob)
                return;
            const url = URL.createObjectURL(blob);
            try {
                await viewer.loadSkin(url, { model: model.value === 'slim' ? 'slim' : 'default' });
            }
            catch (err) {
                URL.revokeObjectURL(url);
                throw err;
            }
            if (skinObjectUrl)
                URL.revokeObjectURL(skinObjectUrl);
            skinObjectUrl = url;
        };
        const grid = document.getElementById('light-wardrobe-grid');
        const menu = document.getElementById('light-wardrobe-menu');
        document.body.appendChild(menu);
        const dialog = document.getElementById('light-capes-dialog');
        const capeGrid = document.getElementById('light-capes-grid');
        const capeStatus = document.getElementById('light-capes-status');
        let library = [], owner = '', chosen = '', deleteId = '', capes = [], activeCapeId = '', pendingCape = '';
        let busy = false, profileReady = false, skinChanged = false;
        const saveButton = document.getElementById('light-appearance-save');
        const syncSave = () => { saveButton.disabled = !profileReady || busy || loadingProfile || !(skinChanged || model.value !== savedModel || pendingCape !== activeCapeId); };
        const sameSkin = async (blob) => {
            if (!activeSkinBlob || blob.size !== activeSkinBlob.size) return false;
            const a = new Uint8Array(await blob.arrayBuffer()), b = new Uint8Array(await activeSkinBlob.arrayBuffer());
            return a.every((v, i) => v === b[i]);
        };
        syncSave();
        const accountKey = async () => { const a = await this.premiumAccount(); return String(a?.uuid || a?.id || a?.name || a?.ID || ''); };
        const dataURL = blob => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
        const toBlob = async (url) => (await fetch(url)).blob();
        const store = next => { if (!owner)
            throw new Error('No hay cuenta seleccionada.'); localStorage.setItem('hexa-wardrobe:' + owner, JSON.stringify(next)); library = next; };
        const setModel = value => { model.value = value; document.querySelectorAll('#light-model-choices .light-choice').forEach(b => b.classList.toggle('active', b.dataset.model === value)); };
        const thumbnail = async (url, target) => {
            const img = new Image();
            img.src = await new skin2D().creatBustTexture(url);
            await img.decode();
            const ctx = target.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            ctx.clearRect(0, 0, target.width, target.height);
            ctx.drawImage(img, 0, 0, target.width, target.height);
        };
        const renderLibrary = () => {
            menu.hidden = true;
            grid.replaceChildren();
            document.getElementById('light-wardrobe-count').textContent = `(${library.length}/5)`;
            const add = document.createElement('button');
            add.type = 'button';
            add.className = 'light-wardrobe-add';
            add.textContent = '+';
            add.title = 'Añadir skin';
            add.disabled = library.length >= 5 || !owner;
            add.onclick = () => { if (!busy && !loadingProfile)
                file.click(); };
            grid.append(add);
            for (const item of library) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'light-wardrobe-tile';
                btn.classList.toggle('active', item.id === chosen);
                btn.setAttribute('aria-label', item.name);
                const thumb = document.createElement('canvas');
                thumb.width = thumb.height = 64;
                btn.append(thumb);
                void thumbnail(item.data, thumb).catch(console.warn);
                btn.onclick = async () => { if (busy || loadingProfile)
                    return; busy = true; syncSave(); try {
                    const blob = await toBlob(item.data);
                    setModel(item.model);
                    await loadSkinBlob(blob);
                    selectedFile = blob;
                    skinChanged = !(await sameSkin(blob));
                    chosen = item.id;
                    renderLibrary();
                }
                catch (e) {
                    status.textContent = e.message;
                }
                finally {
                    busy = false; syncSave();
                } };
                btn.oncontextmenu = e => {
                    e.preventDefault();
                    if (busy || loadingProfile)
                        return;
                    deleteId = item.id;
                    menu.style.left = "0px";
                    menu.style.top = "0px";
                    menu.hidden = false;
                    const rect = menu.getBoundingClientRect();
                    menu.style.left = Math.max(4, Math.min(e.clientX, window.innerWidth - rect.width - 8)) + 'px';
                    menu.style.top = Math.max(4, Math.min(e.clientY, window.innerHeight - rect.height - 8)) + 'px';
                };
                grid.append(btn);
            }
        };
        document.getElementById('light-wardrobe-delete').onclick = async () => { if (busy || loadingProfile)
            return; try {
            store(library.filter(x => x.id !== deleteId));
            if (chosen === deleteId) {
                chosen = '';
                selectedFile = null; skinChanged = false;
                setModel(savedModel);
                await loadSkinBlob(activeSkinBlob);
            }
            renderLibrary();
        }
        catch (e) {
            status.textContent = e.message;
        }
        finally {
            menu.hidden = true; syncSave();
        } };
        document.addEventListener('click', e => { if (!menu.contains(e.target))
            menu.hidden = true; });
        document.addEventListener('keydown', e => { if (e.key === 'Escape')
            menu.hidden = true; });
        window.addEventListener('resize', () => { menu.hidden = true; });
        document.addEventListener('scroll', () => { menu.hidden = true; }, true);
        const capeTip = document.createElement('div');
        capeTip.className = 'light-cape-tooltip';
        capeTip.hidden = true;
        dialog.append(capeTip);
        const hideCapeTip = () => { capeTip.hidden = true; };
        const showCapeTip = btn => {
            capeTip.textContent = btn.dataset.capeTip;
            capeTip.hidden = false;
            const r = btn.getBoundingClientRect(), d = dialog.getBoundingClientRect(), t = capeTip.getBoundingClientRect();
            capeTip.style.left = Math.max(d.left + 6, Math.min(r.left + (r.width - t.width) / 2, d.right - t.width - 6)) + 'px';
            capeTip.style.top = (r.top - t.height - 5 >= d.top ? r.top - t.height - 5 : r.bottom + 5) + 'px';
        };
        capeGrid.addEventListener('scroll', hideCapeTip);
        dialog.addEventListener('close', hideCapeTip);
        const renderCapes = () => {
            hideCapeTip();
            capeGrid.replaceChildren();
            for (const cape of [{ id: '', alias: 'Sin capa' }, ...capes]) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'light-cape-tile';
                btn.classList.toggle('active', cape.id === pendingCape);
                btn.dataset.capeTip = cape.alias || cape.name || 'Capa de Minecraft';
                btn.setAttribute('aria-label', btn.dataset.capeTip);
                if (cape.url) {
                    const cv = document.createElement('canvas');
                    cv.width = 40;
                    cv.height = 64;
                    btn.append(cv);
                    const img = new Image();
                    img.onload = () => { const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false; const scale = img.width / 64; ctx.drawImage(img, scale, scale, 10 * scale, 16 * scale, 0, 0, 40, 64); };
                    img.src = cape.url;
                }
                else {
                    btn.classList.add('light-no-cape');
                    btn.innerHTML = `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#b8b8c2" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg><span>Sin capa</span>`;
                }
                btn.addEventListener('mouseenter', () => showCapeTip(btn));
                btn.addEventListener('mouseleave', hideCapeTip);
                btn.addEventListener('focus', () => showCapeTip(btn));
                btn.addEventListener('blur', hideCapeTip);
                btn.onclick = async () => { pendingCape = cape.id; syncSave(); dialog.close(); try { await viewer.loadCape(cape.url || null); status.textContent = '';  } catch (err) { status.textContent = err.message; } };
                capeGrid.append(btn);
            }
        };
        document.getElementById('light-capes-open').onclick = async () => { if (busy || loadingProfile)
            return; dialog.showModal(); capeStatus.textContent = 'Cargando capas…'; capeGrid.replaceChildren(); try {
            const profile = await this.premiumRequest('profile');
            capes = profile.capes || [];
            renderCapes();
            capeStatus.textContent = '';
        } catch (e) { capeStatus.textContent = e.message; } };
        document.getElementById('light-capes-close').onclick = () => dialog.close();
        const displayActiveCape = async (profile) => {
            const activeCape = (profile.capes || []).find(c => c.state === 'ACTIVE');
            capes = profile.capes || [];
            activeCapeId = pendingCape = activeCape?.id || '';
            const serial = ++capeLoadSerial;
            try {
                await viewer.loadCape(activeCape?.url || null);
            }
            catch (err) {
                if (serial === capeLoadSerial)
                    console.warn('Vista previa de capa:', err);
            }
        };
        document.getElementById('light-model-choices')?.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-model]');
            if (!btn)
                return;
            if (busy || loadingProfile) return;
            model.value = btn.dataset.model; syncSave();
            document.querySelectorAll('#light-model-choices .light-choice').forEach(b => b.classList.toggle('active', b === btn));
            if (selectedFile || activeSkinBlob) {
                try {
                    await loadSkinBlob(selectedFile || activeSkinBlob);
                }
                catch (err) {
                    status.textContent = 'No se pudo mostrar el modelo: ' + err.message;
                }
            }
        });
        file.addEventListener('change', async () => {
            const candidate = file.files?.[0] || null;
            file.value = '';
            if (busy || loadingProfile || !owner || library.length >= 5)
                return;
            const fileName = document.getElementById('light-file-name');
            if (fileName)
                fileName.textContent = candidate?.name || 'Ningún archivo seleccionado';
            if (!candidate)
                return;
            if (candidate.type !== 'image/png' || candidate.size > 2 * 1024 * 1024) {
                status.textContent = 'Elige un PNG de hasta 2 MB.';
                return;
            }
            const img = new Image(), url = URL.createObjectURL(candidate);
            try {
                await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
                if (img.width !== 64 || ![32, 64].includes(img.height))
                    throw new Error('La skin debe medir 64×64 o 64×32 píxeles.');
                const data = await dataURL(candidate);
                if (library.some(x => x.data === data))
                    throw new Error('Esta skin ya está guardada.');
                const item = { id: Date.now().toString(36), name: candidate.name, data, model: model.value };
                store([...library, item]);
                chosen = item.id;
                renderLibrary();
                await loadSkinBlob(candidate);
                selectedFile = candidate;
                skinChanged = !(await sameSkin(candidate));
                status.textContent = '';
            }
            catch (err) {
                status.textContent = err.message || 'No se pudo abrir la skin.';
            }
            finally {
                URL.revokeObjectURL(url); syncSave();
            }
        });
        const refresh = async () => {
            if (loadingProfile || busy)
                return;
            status.textContent = '';
            loadingProfile = true; profileReady = false; syncSave();
            try {
                const key = await accountKey();
                if (key !== owner) {
                    owner = key;
                    selectedFile = null; skinChanged = false;
                    activeSkinBlob = null;
                    chosen = '';
                    library = [];
                    try {
                        library = JSON.parse(localStorage.getItem('hexa-wardrobe:' + owner) || '[]').slice(0, 5);
                    }
                    catch (_) { }
                }
                renderLibrary();
                const profile = await this.premiumRequest('profile');
                await displayActiveCape(profile);
                selectedFile = null; skinChanged = false; chosen = "";
                const skin = profile.skins?.find(s => s.state === 'ACTIVE') || profile.skins?.[0];
                if (skin) {
                    savedModel = String(skin.variant || 'classic').toLowerCase() === 'slim' ? 'slim' : 'classic';
                    if (!selectedFile) {
                        model.value = savedModel;
                        document.querySelectorAll('#light-model-choices .light-choice').forEach(b => b.classList.toggle('active', b.dataset.model === savedModel));
                    }
                }
                if (skin?.url) {
                    try {
                        const response = await fetch(skin.url);
                        if (!response.ok)
                            throw new Error('No se pudo descargar la skin');
                        activeSkinBlob = await response.blob();
                        try {
                            const account = await this.premiumAccount();
                            const accountKey = String(account?.uuid || account?.id || account?.name || account?.ID || '');
                            const reader = new FileReader();
                            reader.onload = () => {
                                if (accountKey && typeof reader.result === 'string')
                                    window.dispatchEvent(new CustomEvent('light-skin-updated', {
                                        detail: { accountKey, skinDataUrl: reader.result }
                                    }));
                            };
                            reader.readAsDataURL(activeSkinBlob);
                        }
                        catch (error) {
                            console.warn('Sincronización skin 2D:', error);
                        }
                        if (!selectedFile)
                            await loadSkinBlob(activeSkinBlob);
                    }
                    catch (err) {
                        console.warn('Skin:', err);
                    }
                }
                status.textContent = ''; profileReady = true; renderLibrary();
            }
            catch (err) {
                status.textContent = err.message || String(err);
            }
            finally {
                loadingProfile = false; syncSave();
            }
        };
        document.getElementById('light-appearance-save')?.addEventListener('click', async (e) => {
            if (loadingProfile) {
                status.textContent = 'Espera a que termine de cargar tu perfil.';
                return;
            }
            const save = e.currentTarget;
            const updateSkin = skinChanged || model.value !== savedModel;
            const updateCape = pendingCape !== activeCapeId;
            if (!updateSkin && !updateCape) {
                syncSave();
                return;
            }
            const skinBlob = selectedFile || activeSkinBlob;
            if (updateSkin && !skinBlob) {
                status.textContent = 'Selecciona un PNG para guardar ese modelo.';
                return;
            }
            if (busy) return;
            busy = true; syncSave();
            save.disabled = true;
            status.textContent = 'Guardando cambios…';
            const completed = [];
            try {
                if (updateSkin) {
                    const bytes = Array.from(new Uint8Array(await skinBlob.arrayBuffer()));
                    await this.premiumRequest('skin', { bytes, variant: model.value });
                    try {
                        const account = await this.premiumAccount();
                        const accountKey = String(account?.uuid || account?.id || account?.name || account?.ID || '');
                        const reader = new FileReader();
                        reader.onload = () => {
                            if (accountKey && typeof reader.result === 'string')
                                window.dispatchEvent(new CustomEvent('light-skin-updated', {
                                    detail: { accountKey, skinDataUrl: reader.result }
                                }));
                        };
                        reader.readAsDataURL(skinBlob);
                    }
                    catch (error) {
                        console.warn('Vista previa 2D:', error);
                    }
                    savedModel = model.value;
                    activeSkinBlob = skinBlob;
                    selectedFile = null; skinChanged = false;
                    if (chosen) {
                        try {
                            store(library.map(x => x.id === chosen ? { ...x, model: savedModel } : x));
                        }
                        catch (err) {
                            console.warn(err);
                        }
                    }
                    completed.push('skin y modelo');
                }
                if (updateCape) {
                    await this.premiumRequest('cape', { capeId: pendingCape });
                    activeCapeId = pendingCape;
                    completed.push('capa');
                }
                status.textContent = 'Cambios guardados correctamente.';
                notify('Cambios guardados correctamente.', 'success');
            }
            catch (err) {
                status.textContent = (completed.length ? 'Se guardó ' + completed.join(' y ') + ', pero hubo un error con el resto: ' : 'No se pudieron guardar los cambios: ') + (err.message || String(err));
            }
            finally {
                busy = false; syncSave();
                syncSave();
            }
        });
        document.getElementById('appearance')?.addEventListener('click', refresh);
        window.addEventListener('light-accounts-changed-selection', () => { dialog.close(); void refresh(); });
    }

}
export default Settings;

import { beginLoading } from '../utils/loading.js';
/**
 * @author DevAlex
 * @license CC-BY-NC 4.0
 */
import { inspectMods, removeBadMods, showIntegrityBlock } from '../utils/instance-integrity.js';
import { notify, syncToastPosition, setInstallProgress } from '../utils/toast.js';
import { checkAuthorization } from '../utils/authorization.js';
import { logoutActiveAccount, config, database, logger, changePanel, appdata, pkg, popup } from '../utils.js';
const { Launch } = require('minecraft-java-core');
const { shell, ipcRenderer } = require('electron');
function confirmLocalDeletion(name) {
    return new Promise(resolve => {
        const en = document.documentElement.lang === 'en';
        const previous = document.activeElement;
        const dialog = document.createElement('dialog');
        dialog.className = 'light-delete-dialog';
        dialog.innerHTML = `<header><h2 id="light-delete-title">${en ? 'DELETE LOCAL DATA' : 'ELIMINAR DATOS LOCALES'}</h2><button type="button" class="light-delete-x" aria-label="${en ? 'Close' : 'Cerrar'}">×</button></header><strong class="light-delete-name"></strong><p>${en ? 'Delete the local data of this instance?' : '¿Quieres eliminar los datos locales de esta instancia?'}</p><p class="light-delete-warning">${en ? 'Local worlds, settings and screenshots may be permanently lost.' : 'Se pueden perder permanentemente los mundos, configuraciones y capturas locales.'}</p><footer><button type="button" class="light-delete-cancel">${en ? 'Cancel' : 'Cancelar'}</button><button type="button" class="light-delete-accept">${en ? 'Delete data' : 'Eliminar datos'}</button></footer>`;
        dialog.setAttribute('aria-labelledby', 'light-delete-title');
        dialog.querySelector('.light-delete-name').textContent = name;
        document.body.append(dialog);
        dialog.addEventListener('close', () => {
            const accepted = dialog.returnValue === 'delete';
            dialog.remove();
            if (previous?.isConnected) previous.focus({preventScroll:true});
            resolve(accepted);
        }, {once:true});
        dialog.querySelector('.light-delete-x').onclick = () => dialog.close();
        dialog.querySelector('.light-delete-cancel').onclick = () => dialog.close();
        dialog.querySelector('.light-delete-accept').onclick = () => dialog.close('delete');
        dialog.addEventListener('cancel', event => { event.preventDefault(); dialog.close(); });
        dialog.showModal();
        dialog.querySelector('.light-delete-cancel').focus();
    });
}

class Home {
    static id = "home";
    async init(config) {
        this.config = config;
        this.db = new database();
        this.codeAccess = new Map();
        try {
            const saved = JSON.parse(localStorage.getItem('hexa-instance-code-access-v1') || '[]');
            this.codeAccess = new Map(saved.map(([name, entries]) => [name, new Map(entries)]));
        }
        catch (error) {
            console.warn('No se pudieron restaurar los accesos:', error);
        }
        try {
            this.forgottenInstances = JSON.parse(localStorage.getItem('hexa-forgotten-v1') || '{}');
        }
        catch (_) {
            this.forgottenInstances = {};
        }

        this.renderSidebarAvatars();
        this.instancesSelect().catch(error => console.warn("Instances:", error));
        document.querySelector('.settings-btn')?.addEventListener('click', async () => {
            if (window.lightInstanceInstalling || window.lightInstanceRunning) {
                await changePanel('settings');
                if (document.querySelector('.panel.settings.active')) document.getElementById('java')?.click();
                return;
            }
            document.querySelector('.instance-select').click();
        });
        document.querySelector('.player-options')?.addEventListener('click', () => document.querySelector('.instance-select').click());
        document.querySelector('.v66-collapse').onclick = () => { const side = document.querySelector('.v66-sidebar'); side.classList.toggle('compact'); side.querySelector('.v66-collapse').textContent = side.classList.contains('compact') ? '›' : '‹'; };
        document.querySelectorAll('[data-v66-tab]').forEach(button => button.addEventListener('click', async () => {
            const id = button.dataset.v66Tab;
            if (id === 'logout') return logoutActiveAccount();
            await changePanel('settings');
            if (!document.querySelector('.panel.settings.active')) return;
            document.getElementById(id)?.click();
        }));
    }
    bindInstanceTooltip(element, instance, sidebar) {
        let timer, inside = false;
        const hide = () => {
            inside = false;
            clearTimeout(timer);
            const tip = document.querySelector('.instance-tooltip');
            if (tip && tip._owner === element) { tip.style.display = 'none'; tip._owner = null; }
        };
        const show = () => {
            if (!inside || !element.isConnected || !element.getClientRects().length) return;
            let tip = document.querySelector('.instance-tooltip');
            if (!tip) { tip = document.createElement('div'); tip.className = 'instance-tooltip'; document.body.append(tip); }
            this.fillInstanceTooltip(tip, instance);
            tip._owner = element;
            tip.style.display = 'block';
            const position = () => {
                if (tip._owner !== element) return;
                if (!inside || !element.isConnected || !element.getClientRects().length || !element.closest('.panel')?.classList.contains('active')) { hide(); return; }
                const r = element.getBoundingClientRect();
                tip.style.left = Math.max(4, Math.min(sidebar ? r.right + 6 : r.left + (r.width - tip.offsetWidth) / 2, innerWidth - tip.offsetWidth - 4)) + 'px';
                tip.style.top = Math.max(4, Math.min(sidebar ? r.top : r.bottom + 5, innerHeight - tip.offsetHeight - 4)) + 'px';
                tip._watch = requestAnimationFrame(position);
            };
            cancelAnimationFrame(tip._watch);
            position();
        };
        element.addEventListener('pointerenter', () => {
            clearTimeout(timer); inside = true;
            if (sidebar) show(); else timer = setTimeout(show, 400);
        });
        for (const event of ['pointerleave', 'click', 'contextmenu']) element.addEventListener(event, hide);
    }
    instanceDescription(instance) {
        return [instance.description, instance.subtitle].find(value => typeof value === 'string' && value.trim())?.trim() || instance.name;
    }
    fillInstanceTooltip(tooltip, instance) {
        tooltip.replaceChildren();
        for (const [index, value] of [instance.name, `Minecraft ${instance.loadder?.minecraft_version || '?'}`, this.instanceDescription(instance)].entries()) {
            const line = document.createElement('div'); line.textContent = value; line.className = ['v66-tip-title', 'v92-tip-version', 'v92-tip-description'][index]; tooltip.append(line);
        }
    }
    instanceCode(instance) {
        const code = instance.InstanceCode ?? instance.password;
        return typeof code === 'string' ? code.trim() : '';
    }
    whitelistAllows(instance, name) {
        return !instance.whitelistActive || (Boolean(name) &&
            Array.isArray(instance.whitelist) && instance.whitelist.some(user => String(user).toLowerCase() === String(name).toLowerCase()));
    }
    hasCodeAccess(instance, name) {
        const code = this.instanceCode(instance);
        if (!code)
            return true;
        return Boolean(name) && this.codeAccess?.get(String(name).toLowerCase())?.get(instance.name) === code;
    }
    isForgotten(instance, name) {
        return !instance.whitelistActive && !this.instanceCode(instance) && !!name && (this.forgottenInstances?.[name.toLowerCase()] || []).includes(instance.name);
    }
    async filterAuthorizedInstances(instancesList, authName) {
        return instancesList.filter(instance => this.whitelistAllows(instance, authName) &&
            this.hasCodeAccess(instance, authName) && !this.isForgotten(instance, authName));
    }
    setBackground(instance) {
        const image = [instance?.backgroundUrl, instance?.background].find(value => typeof value === 'string' && value.trim())?.trim() || 'assets/images/fondo.png';
        const target = document.querySelector('.light-instance-background');
        if (target && (this._backgroundImage !== image || !target.style.backgroundImage)) {
            target.style.backgroundImage = `url(${JSON.stringify(image)})`;
            this._backgroundImage = image;
        }
    }
    socialLick() {
        document.querySelectorAll('.social-block').forEach(social => {
            social.addEventListener('click', () => {
                shell.openExternal(social.dataset.url);
            });
        });
    }
    async isCurrentInstance(name) {
        const current = await this.db.readData('configClient') || {};
        return current.instance_selct === name;
    }
    notifyInstanceSelectionBlocked() {
        notify(window.lightInstanceRunning
            ? 'No puedes cambiar de instancia mientras Minecraft está abierto.'
            : 'No puedes cambiar de instancia mientras Minecraft se está instalando.', 'warning');
    }
    async renderSidebarAvatars(provided = null) {
        try {
            const configClient = await this.db.readData('configClient') || {};
            const auth = await this.db.readData('accounts', configClient.account_selected);
            const allInstances = provided ?? await config.getInstanceList();
            const instancesList = await this.filterAuthorizedInstances(allInstances, auth?.name);
            const container = document.querySelector('.instance-avatars');
            if (!container)
                return;
            const sidebarState = JSON.stringify({
                account: auth?.name || '',
                instances: instancesList.map(instance => ({
                    name: instance.name,
                    avatar: instance.avatarUrl || instance.iconUrl || instance.icon || '',
                    background: instance.backgroundUrl || instance.background || '',
                    version: instance.loadder?.minecraft_version || '',
                    description: this.instanceDescription(instance)
                }))
            });
            if (this._sidebarState === sidebarState &&
                container.children.length === instancesList.length &&
                [...container.children].every((el, i) => el.classList.contains('instance-avatar') &&
                    el.dataset.name === instancesList[i].name)) {
                container.querySelectorAll('.instance-avatar').forEach(el => {
                    el.classList.toggle('active', el.dataset.name === configClient.instance_selct);
                });
                return;
            }
            this._sidebarState = sidebarState;
            const oldTip = document.querySelector('.instance-tooltip');
            if (oldTip && container.contains(oldTip._owner)) { oldTip.style.display = 'none'; oldTip._owner = null; }
            container.innerHTML = '';
            let tooltip = document.querySelector('.instance-tooltip');
            if (!tooltip) {
                tooltip = document.createElement('div');
                tooltip.className = 'instance-tooltip';
                tooltip.style.display = 'none';
                document.body.appendChild(tooltip);
            }
            const defaultAvatar = 'assets/images/instancias/logo.png';
            for (const instance of instancesList) {
                const bg = instance.backgroundUrl ||
                    instance.background ||
                    '';
                const avatar = instance.avatarUrl ||
                    instance.iconUrl ||
                    instance.icon ||
                    '';
                const el = document.createElement('div');
                el.className = 'instance-avatar';
                el.dataset.name = instance.name;
                el.style.backgroundImage =
                    `url('${avatar || bg || defaultAvatar}')`;
                if (configClient.instance_selct === instance.name) {
                    el.classList.add('active');
                }
                this.bindInstanceTooltip(el, instance, true);
                el.addEventListener('click', async () => {
                    try {
                        if (await this.isCurrentInstance(instance.name)) {
                            notify('Esta instancia ya está seleccionada.', 'info');
                            return;
                        }
                        if (window.lightInstanceInstalling || window.lightInstanceRunning) {
                            this.notifyInstanceSelectionBlocked();
                            return;
                        }
                        const previous = container.querySelector('.instance-avatar.active');
                        if (window.lightInstanceInstalling || window.lightInstanceRunning) {
                            this.notifyInstanceSelectionBlocked();
                            return;
                        }
                        if (previous)
                            previous.classList.remove('active');
                        el.classList.add('active');
                        configClient.instance_selct = instance.name;
                        await this.db.updateData('configClient', configClient);
                        ipcRenderer.send('instance-changed', {
                            instanceName: instance.name
                        });
                        this.setBackground(instance);

                        notify(`Instancia seleccionada: ${instance.name}`, 'success');
                    }
                    catch (error) {
                        console.warn('Error seleccionando instancia:', error);
                    }
                });
                container.appendChild(el);
            }
        }
        catch (error) {
            console.warn('Error renderizando avatares:', error);
        }
    }
    async instancesSelect() {
        const configClient = await this.db.readData('configClient') || {};
        const auth = await this.db.readData('accounts', configClient.account_selected);
        const allInstances = await config.getInstanceList().catch(() => []);
        let instancesList = await this.filterAuthorizedInstances(allInstances, auth?.name);
        let instanceSelect = instancesList.find(instance => instance.name === configClient.instance_selct)?.name || null;
        const playBTN = document.querySelector('.play-btn');
        const instanceBTN = document.querySelector('.instance-select');
        const instancePopup = document.querySelector('.instance-popup');
        const instancesListPopup = document.querySelector('.instances-List');
        const instanceCloseBTN = document.querySelector('.close-popup');
        const searchInput = document.querySelector('.instances-search');
        const codeInput = document.querySelector('.code-unlock-input');
        const unlockButton = document.querySelector('.code-unlock-button');
        const messageDiv = document.querySelector('.code-unlock-message');
        const codeToggleButton = document.querySelector('.instances-code-toggle');
        const codeSectionPanel = document.querySelector('.code-unlock-section');
        const codeCloseButton = document.querySelector('.code-unlock-close');
        if (instanceBTN) {
            instanceBTN.style.display = 'none';
        }
        if (!instanceSelect && instancesList.length > 0) {
            instanceSelect = instancesList[0].name;
            configClient.instance_selct = instanceSelect;
            await this.db.updateData('configClient', configClient);
        }
        const selectedInstance = instancesList.find(instance => instance.name === instanceSelect);
        if (selectedInstance) {

            this.setBackground(selectedInstance);
        }
        else {
            this.setBackground(null);
        }
        const refreshInstances = async (provided = null) => {
            try {
                const currentConfig = await this.db.readData('configClient') || {};
                const currentAuth = await this.db.readData('accounts', currentConfig.account_selected);
                const latestInstances = provided || await config.getInstanceList();
                instancesList =
                    await this.filterAuthorizedInstances(latestInstances, currentAuth?.name);
                const selectedIsAllowed = instancesList.some(instance => instance.name === currentConfig.instance_selct);
                if (!selectedIsAllowed) {
                    const fallback = instancesList[0] || null;
                    instanceSelect = fallback?.name || null;
                    currentConfig.instance_selct = instanceSelect;
                    await this.db.updateData('configClient', currentConfig);
                    if (fallback) {

                        this.setBackground(fallback);
                        ipcRenderer.send('instance-changed', {
                            instanceName: fallback.name
                        });
                    }
                    else {

                        this.setBackground(null);
                    }
                }
                else {
                    instanceSelect = currentConfig.instance_selct;
                    this.setBackground(instancesList.find(item => item.name === instanceSelect));
                }
                await this.renderSidebarAvatars(latestInstances);
            }
            catch (error) {
                console.warn('Error actualizando instancias:', error);
            }
        };
        const toggleCodePanel = (show) => {
            if (!codeSectionPanel)
                return;
            codeSectionPanel.hidden = !show;
            if (show) {
                codeInput?.focus();
            }
        };
        let forgetMenu;
        const closeForgetMenu = () => { forgetMenu?.remove(); forgetMenu = null; };
        document.addEventListener('pointerdown', event => { if (forgetMenu && !forgetMenu.contains(event.target))
            closeForgetMenu(); });
        document.addEventListener('keydown', event => { if (event.key === 'Escape')
            closeForgetMenu(); });
        window.addEventListener('blur', closeForgetMenu);
        const closeSelector = () => {
            closeForgetMenu();
            if (instancePopup) {
                instancePopup.style.display = 'none';
                const tip = document.querySelector('.instance-tooltip'); if (tip) { tip.style.display = 'none'; tip._owner = null; }
                syncToastPosition();
            }
            toggleCodePanel(false);
        };
        const showCodeMessage = (message, color) => {
            if (!messageDiv)
                return;
            messageDiv.textContent = message;
            messageDiv.style.color = color;
        };
        toggleCodePanel(false);
        const renderInstanceCards = async (provided = null) => {
            if (!instancesListPopup)
                return;
            const latestInstances = provided || await config.getInstanceList();
            const currentConfig = await this.db.readData('configClient') || {};
            const account = await this.db.readData('accounts', currentConfig.account_selected);
            const allowedNames = new Set(latestInstances.filter(instance => this.whitelistAllows(instance, account?.name) && this.hasCodeAccess(instance, account?.name)).map(instance => instance.name));
            const search = (searchInput?.value || '').trim().toLowerCase();
            closeForgetMenu();
            const oldTip = document.querySelector('.instance-tooltip');
            if (oldTip && instancesListPopup.contains(oldTip._owner)) { oldTip.style.display = 'none'; oldTip._owner = null; }
            instancesListPopup.replaceChildren();
            const filteredInstances = latestInstances.filter(instance => !this.isForgotten(instance, account?.name) && (!this.instanceCode(instance) || allowedNames.has(instance.name)) && String(instance.name || '')
                .toLowerCase()
                .includes(search));
            if (!filteredInstances.length) {
                const empty = document.createElement('div');
                empty.className = 'no-instances';
                empty.textContent =
                    'No se encontraron instancias disponibles.';
                instancesListPopup.appendChild(empty);
                return;
            }
            for (const instance of filteredInstances) {
                const allowed = allowedNames.has(instance.name);
                const bg = instance.backgroundUrl ||
                    instance.background ||
                    '';
                const avatar = instance.avatarUrl ||
                    instance.iconUrl ||
                    instance.icon ||
                    'assets/images/instancias/logo.png';
                const card = document.createElement('div');
                card.className = 'instance-card';
                card.tabIndex = 0;
                card.setAttribute('role', 'button');
                if (!allowed) {
                    card.classList.add('is-locked');
                }
                if (allowed && instance.name === instanceSelect) {
                    card.classList.add('active-instance');
                }
                const banner = document.createElement('div');
                banner.className = 'instance-banner';
                if (bg) {
                    banner.style.backgroundImage =
                        `url(${JSON.stringify(bg)})`;
                }
                const state = document.createElement('span');
                state.className = 'instance-state';
                state.textContent = allowed ? 'LISTA' : 'SIN ACCESO';
                const info = document.createElement('div');
                info.className = 'instance-card-info';
                const image = document.createElement('img');
                image.className = 'instance-card-icon';
                image.src = avatar;
                image.alt = '';
                image.onerror = () => {
                    image.onerror = null;
                    image.src = 'assets/images/instancias/logo.png';
                };
                const copy = document.createElement('div');
                copy.className = 'instance-card-copy';
                const name = document.createElement('div');
                name.className = 'instance-name';
                name.textContent = instance.name;
                const meta = document.createElement('div');
                meta.className = 'instance-meta';
                const version = instance.loadder?.minecraft_version ||
                    'Desconocida';
                const loader = instance.loadder?.loadder_type ||
                    'Vanilla';
                meta.textContent = `Minecraft ${version} · ${loader}`;
                copy.append(name, meta);
                info.append(image, copy);
                card.append(banner, state, info);
                const selectInstance = async () => {
                    if (allowed && await this.isCurrentInstance(instance.name)) { closeSelector(); return; }
                    if (window.lightInstanceInstalling || window.lightInstanceRunning) {
                        this.notifyInstanceSelectionBlocked();
                        return;
                    }
                    if (!allowed) {
                        notify('No estás registrado en la whitelist de esta instancia.', 'warning');
                        return;
                    }
                    try {
                        await refreshInstances();
                        if (window.lightInstanceInstalling || window.lightInstanceRunning) {
                            this.notifyInstanceSelectionBlocked();
                            return;
                        }
                        if (!instancesList.some(item => item.name === instance.name)) {
                            notify('Ya no tienes acceso a esta instancia.', 'warning');
                            await renderInstanceCards();
                            return;
                        }
                        const currentConfig = await this.db.readData('configClient') || {};
                        if (window.lightInstanceInstalling || window.lightInstanceRunning) {
                            this.notifyInstanceSelectionBlocked();
                            return;
                        }
                        currentConfig.instance_selct = instance.name;
                        await this.db.updateData('configClient', currentConfig);
                        instanceSelect = instance.name;
                        ipcRenderer.send('instance-changed', {
                            instanceName: instance.name
                        });

                        this.setBackground(instance);
                        closeSelector();
                        await this.renderSidebarAvatars();
                        notify(`Instancia seleccionada: ${instance.name}`, 'success');
                    }
                    catch (error) {
                        console.error('Error seleccionando instancia:', error);
                    }
                };
                this.bindInstanceTooltip(card, instance, false);
                card.addEventListener('contextmenu', event => {
                    event.preventDefault();
                    closeForgetMenu();
                    if (!allowed) return;
                    const menu = document.createElement('div'); forgetMenu = menu;
                    menu.className = 'v80-instance-menu';
                    const action = document.createElement('button');
                    action.type = 'button';
                    action.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg><span>Eliminar datos locales</span>';
                    menu.append(action);
                    document.body.append(menu);
                    menu.style.left = Math.max(4, Math.min(event.clientX, innerWidth-menu.offsetWidth-4))+'px';
                    menu.style.top = Math.max(4, Math.min(event.clientY, innerHeight-menu.offsetHeight-4))+'px';
                    action.focus({preventScroll:true});
                    action.onclick = async () => {
                        closeForgetMenu();
                        if (window.lightInstanceInstalling || window.lightInstanceRunning) return this.notifyInstanceSelectionBlocked();
                        if (!(await confirmLocalDeletion(instance.name))) return;
                        try {
                            const fs = require('fs'), path = require('path');
                            let base = path.resolve((await this.db.readData('configClient'))?.launcher_config?.install_folder || path.join(await appdata(), process.platform === 'darwin' ? this.config.dataDirectory : '.'+this.config.dataDirectory));
                            let name = instance.name;
                            if (instance.protectedStorage === true) { base = path.join(base,'light-storage'); name = require('crypto').createHash('sha256').update(name).digest('hex').slice(0,32); }
                            if (!name || name === '.' || name === '..' || /[\\/:]/.test(name)) throw Error('Nombre inválido');
                            const parent = path.join(base,'instances'), target = path.join(parent,name);
                            for (const folder of [base,parent,target]) { if (fs.existsSync(folder) && fs.lstatSync(folder).isSymbolicLink()) throw Error('Ruta no válida'); }
                            if (window.lightInstanceInstalling || window.lightInstanceRunning) return;
                            await fs.promises.rm(target,{recursive:true,force:true}); notify('Datos locales eliminados.','success');
                        } catch (error) { console.error(error); notify('No se pudieron eliminar los datos.','error'); }
                    };
                });
                card.addEventListener('click', selectInstance);
                card.addEventListener('keydown', event => {
                    if (event.key === 'Enter' ||
                        event.key === ' ') {
                        event.preventDefault();
                        selectInstance();
                    }
                });
                instancesListPopup.appendChild(card);
            }
        };
        instanceBTN?.addEventListener('click', async () => {
            if (!instancePopup || !instancesListPopup)
                return;
            instancePopup.style.display = 'flex';
            const cfg = await this.db.readData('configClient') || {};
            const user = await this.db.readData('accounts', cfg.account_selected);
            document.querySelector('.v66-user').textContent = user?.name || '';
            document.querySelector('.v66-avatar').style.backgroundImage = document.querySelector('.player-head').style.backgroundImage;
            syncToastPosition();
            if (searchInput) {
                searchInput.value = '';
            }
            toggleCodePanel(false);
            instancesListPopup.replaceChildren();
            const done = beginLoading(instancesListPopup);
            try {
                const latest = await config.getInstanceList();
                await refreshInstances(latest);
                await renderInstanceCards(latest);
            }
            catch (error) {
                console.error('Error cargando instancias:', error);
                instancesListPopup.textContent = 'No se pudieron cargar las instancias. / Could not load instances.';
                const retry = document.createElement('button');
                retry.textContent = 'Reintentar / Retry';
                retry.onclick = () => instanceBTN.click();
                instancesListPopup.appendChild(retry);
            } finally { done(); }
        });
        window.lightOpenInstances = () => instanceBTN?.click();
        if (window.lightOpenInstancesPending && document.querySelector('.panel.home.active')) { window.lightOpenInstancesPending = false; window.lightOpenInstances(); }
        searchInput?.addEventListener('input', () => {
            renderInstanceCards().catch(error => {
                console.error('Error buscando instancias:', error);
            });
        });
        instanceCloseBTN?.addEventListener('click', closeSelector);
        instancePopup?.addEventListener('keydown', event => {
            if (event.key !== 'Escape')
                return;
            if (codeSectionPanel && !codeSectionPanel.hidden) {
                toggleCodePanel(false);
            }

        });
        codeToggleButton?.addEventListener('click', () => {
            if (!codeSectionPanel)
                return;
            toggleCodePanel(codeSectionPanel.hidden);
        });
        codeCloseButton?.addEventListener('click', () => {
            toggleCodePanel(false);
        });
        const updateInstanceCards = async () => {
            await refreshInstances();
            await renderInstanceCards();
        };
        if (codeInput && unlockButton) {
            codeInput.addEventListener('keydown', event => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    unlockButton.click();
                }
            });
            unlockButton.addEventListener('click', async () => {
                if (unlockButton.disabled)
                    return;
                const codigo = codeInput.value.trim();
                showCodeMessage('', '');
                if (!codigo) {
                    notify('Introduce un código de acceso.', 'warning');
                    return;
                }
                unlockButton.disabled = true;
                unlockButton.textContent = 'VALIDANDO...';
                try {
                    const currentConfig = await this.db.readData('configClient') || {};
                    const cuenta = await this.db.readData('accounts', currentConfig.account_selected);
                    if (!cuenta?.name) {
                        notify('Selecciona una cuenta antes de canjear un código.', 'warning');
                        return;
                    }
                    const latest = await config.getInstanceList();
                    const matches = latest.filter(instance => this.instanceCode(instance) === codigo);
                    if (!matches.length) {
                        notify('Código incorrecto.', 'error');
                        return;
                    }
                    if (matches.length !== 1) {
                        notify('Código duplicado en la configuración del servidor.', 'error');
                        return;
                    }
                    const instance = matches[0];
                    if (!this.whitelistAllows(instance, cuenta.name)) {
                        notify('No estás registrado en la whitelist de esta instancia.', 'warning');
                        return;
                    }
                    if (this.hasCodeAccess(instance, cuenta.name)) {
                        notify('Ya tienes acceso a esta instancia.', 'info');
                        return;
                    }
                    this.codeAccess ??= new Map();
                    const key = cuenta.name.toLowerCase();
                    if (!this.codeAccess.has(key))
                        this.codeAccess.set(key, new Map());
                    this.codeAccess.get(key).set(instance.name, codigo);
                    try {
                        localStorage.setItem('hexa-instance-code-access-v1', JSON.stringify(Array.from(this.codeAccess, ([name, entries]) => [name, Array.from(entries)])));
                    }
                    catch (error) {
                        console.warn('No se pudieron guardar los accesos:', error);
                    }
                    codeInput.value = '';
                    toggleCodePanel(false);
                    await updateInstanceCards();
                    notify(`Instancia canjeada correctamente: ${instance.name}`, 'success');
                    window.dispatchEvent(new Event('instances-updated'));
                }
                catch (error) {
                    console.error('Error al canjear código:', error);
                    notify('Error al conectar con el servidor.', 'error');
                }
                finally {
                    unlockButton.disabled = false;
                    unlockButton.textContent = 'CANJEAR';
                }
            });
        }
        else {
            console.warn('No se encontraron los elementos para canjear códigos.');
        }
        let refreshing = false;
        setInterval(async () => {
            if (refreshing || !document.querySelector('.panel.home.active, .panel.settings.active')) return;
            refreshing = true;
            try {
                await refreshInstances();
            }
            catch (error) {
                console.warn('Error actualizando instancias:', error);
            } finally { refreshing = false; }
        }, 2500);
        playBTN?.addEventListener('click', () => {
            if (this.integrityBusy)
                return;
            this.integrityBusy = true;
            this.startGame().catch(error => { console.error(error); notify('No se pudo verificar o iniciar la instancia.', 'error'); }).finally(() => { this.integrityBusy = false; });
        });
    }
    async startGame() {
        if (window.lightInstanceInstalling || window.lightInstanceRunning) {
            notify(window.lightInstanceRunning ? 'Minecraft ya está abierto.' : 'Minecraft ya se está iniciando.', 'warning');
            return;
        }
        if (!(await checkAuthorization()).allowed) {
            await changePanel('home');
            return;
        }
        const rawConfig = await this.db.readData('configClient');
        let configClient = rawConfig || {};
        let needPersist = false;
        if (!rawConfig || typeof rawConfig !== 'object') {
            needPersist = true;
            configClient = {
                account_selected: null,
                instance_selct: null,
                java_config: {
                    java_path: null,
                    java_memory: { min: 2, max: 4 }
                },
                game_config: {
                    screen_size: { width: 854, height: 480 }
                },
                launcher_config: {
                    download_multi: 5,
                    theme: 'auto',
                    closeLauncher: 'close-launcher',
                    intelEnabledMac: true
                }
            };
        }
        if (!configClient.launcher_config) {
            configClient.launcher_config = {
                download_multi: 5,
                theme: 'auto',
                closeLauncher: 'close-launcher',
                intelEnabledMac: true
            };
            needPersist = true;
        }
        if (!configClient.java_config) {
            configClient.java_config = {
                java_path: null,
                java_memory: { min: 2, max: 4 }
            };
            needPersist = true;
        }
        if (!configClient.java_config.java_memory) {
            configClient.java_config.java_memory = {
                min: 2,
                max: 4
            };
            needPersist = true;
        }
        if (!configClient.game_config) {
            configClient.game_config = {
                screen_size: { width: 854, height: 480 }
            };
            needPersist = true;
        }
        if (!configClient.game_config.screen_size) {
            configClient.game_config.screen_size = {
                width: 854,
                height: 480
            };
            needPersist = true;
        }
        if (needPersist) {
            try {
                await this.db.updateData('configClient', configClient);
            }
            catch (error) {
                console.warn('Error guardando configuración:', error);
            }
        }
        const authenticator = configClient.account_selected
            ? await this.db.readData('accounts', configClient.account_selected)
            : null;
        if (!authenticator || authenticator.error || !authenticator.name ||
            (authenticator.meta?.type === 'Xbox' && !authenticator.access_token)) {
            new popup().openPopup({
                title: 'Inicia sesión',
                content: 'Selecciona una cuenta Microsoft válida antes de jugar.',
                color: 'red',
                options: true
            });
            return;
        }
        const instances = await config.getInstanceList();
        const options = instances.find(instance => instance.name === configClient.instance_selct);
        const playInstanceBTN = document.querySelector('.play-instance');
        const infoStartingBOX = document.querySelector('.info-starting-game');
        if (!options) {
            new popup().openPopup({
                title: 'Error',
                content: 'No se encontró la instancia seleccionada.',
                color: 'red',
                options: true
            });
            return;
        }
        if (!authenticator) {
            new popup().openPopup({
                title: 'Error',
                content: 'No hay una cuenta seleccionada.',
                color: 'red',
                options: true
            });
            return;
        }
        const authorizedInstances = await this.filterAuthorizedInstances(instances, authenticator.name);
        if (!authorizedInstances.some(instance => instance.name === options.name)) {
            new popup().openPopup({
                title: 'Acceso denegado',
                content: `No tienes permiso para lanzar la instancia ${options.name}.`,
                color: 'red',
                options: true
            });
            return;
        }
        const opt = {
            url: options.url,
            authenticator,
            timeout: 10000,
            path: configClient.launcher_config.install_folder || `${await appdata()}/${process.platform === 'darwin'
                ? this.config.dataDirectory
                : `.${this.config.dataDirectory}`}`,
            instance: options.name,
            version: options.loadder?.minecraft_version,
            detached: configClient.launcher_config.closeLauncher !==
                'close-all',
            downloadFileMultiple: configClient.launcher_config.download_multi,
            intelEnabledMac: configClient.launcher_config.intelEnabledMac,
            loader: {
                type: options.loadder?.loadder_type,
                build: options.loadder?.loadder_version,
                enable: options.loadder?.loadder_type !== 'none'
            },
            verify: options.verify,
            ignored: Array.isArray(options.ignored)
                ? [...options.ignored]
                : [],
            javaPath: configClient.java_config?.java_path,
            screen: {
                width: configClient.game_config.screen_size.width,
                height: configClient.game_config.screen_size.height
            },
            memory: {
                min: `${configClient.java_config.java_memory.min * 1024}M`,
                max: `${configClient.java_config.java_memory.max * 1024}M`
            }
        };
        if (options.protectedStorage === true) {
            const crypto = require('crypto');
            const path = require('path');
            const id = crypto.createHash('sha256').update(options.name, 'utf8').digest('hex').slice(0, 32);
            opt.path = path.join(opt.path, 'light-storage');
            opt.instance = id;
        }
        const strict = options.strictMods === true;
        let repairedMods = false;
        if (strict) {
            const result = await inspectMods(opt);
            const key = JSON.stringify([configClient.account_selected, result.root, result.fingerprint, result.bad.map(x => x.rel).sort()]);
            if (result.bad.length) {
                if (this.integrityConfirmation !== key) {
                    this.integrityConfirmation = key;
                    showIntegrityBlock();
                    return;
                }
                this.integrityConfirmation = null;
                await removeBadMods(result);
                repairedMods = true;
            }
            this.integrityConfirmation = null;
            opt.verify = false;
            opt.ignored = opt.ignored.filter(x => !/^mods(?:[\\/]|$)/i.test(x));
        }
        else
            this.integrityConfirmation = null;
        const launch = new Launch();
        if (strict) {
            const originalDownload = launch.DownloadGame.bind(launch);
            launch.DownloadGame = async () => {
                try {
                    const data = await originalDownload();
                    if (data.error)
                        return data;
                    const result = await inspectMods(opt);
                    if (result.bad.length || result.missing.length) {
                        showIntegrityBlock();
                        return { error: 'La verificación final de mods falló.' };
                    }
                    if (!(await checkAuthorization()).allowed)
                        return { error: 'Autorización revocada.' };
                    if (repairedMods)
                        notify('Verificación completada. Archivos no autorizados eliminados y mods restaurados.', 'success');
                    return data;
                }
                catch (error) {
                    return { error: String(error.message || error) };
                }
            };
        }
        window.lightInstanceInstalling = true;
        window.lightInstanceRunning = false;
        const currentPanel = document.querySelector('.panel.settings.active');
        if (currentPanel)
            notify('Instalando instancia…', 'info');
        const instanceName = options.name ||
            options.title ||
            opt.version?.name ||
            'Minecraft';
        const bar1 = document.getElementById('p-bar-1');
        const bar2 = document.getElementById('p-bar-2');
        const infoText = document.getElementById('info-text');
        const title = document.getElementById('display-title');
        const elapsedLabel = document.getElementById('loading-elapsed');
        const mainBox = document.getElementById('main-box');
        const loadingContainer = document.getElementById('loading-bars-container');
        const playingStatus = document.getElementById('playing-status');
        const startImg = document.getElementById('start-img');
        let loadingTimer = null;
        let playingTimeout = null;
        let finished = false;
        let playingTransitionStarted = false;
        let verificationStarted = false;
        let downloadedFiles = false;
        let openingNoticeTimer = null;
        const installStartedAt = Date.now();
        const installElapsed = () => {
            const s = Math.floor((Date.now() - installStartedAt) / 1000);
            return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        };
        const updateInstall = (status, percent) => setInstallProgress({
            name: instanceName, status, percent, elapsed: installElapsed()
        });
        const safeInstallUpdate = (status, percent) => {
            try {
                updateInstall(status, percent);
            }
            catch (err) {
                console.warn('Aviso de instalación:', err);
            }
        };
        const finishInstallNotice = () => {
            clearInterval(installClock);
            try {
                setInstallProgress(null);
            }
            catch (err) {
                console.warn('Cierre del aviso:', err);
            }
        };
        const installClock = setInterval(() => {
            if (!finished && !playingTransitionStarted) {
                try {
                    setInstallProgress({ elapsed: installElapsed() });
                }
                catch (err) {
                    console.warn('Contador del aviso:', err);
                }
            }
        }, 1000);
        safeInstallUpdate('Preparando instalación...', 0);
        const stopLoadingTimer = () => {
            if (loadingTimer !== null) {
                clearInterval(loadingTimer);
                loadingTimer = null;
            }
        };
        const startLoadingTimer = () => {
            stopLoadingTimer();
            const startTime = Date.now();
            const updateTime = () => {
                const elapsed = Math.floor((Date.now() - startTime) / 1000);
                const minutes = Math.floor(elapsed / 60);
                const seconds = elapsed % 60;
                if (elapsedLabel) {
                    elapsedLabel.textContent =
                        `${String(minutes).padStart(2, '0')}:` +
                            `${String(seconds).padStart(2, '0')}`;
                }
            };
            updateTime();
            loadingTimer = setInterval(updateTime, 1000);
        };
        const resetLoadingUI = () => {
            stopLoadingTimer();
            if (playingTimeout !== null) {
                clearTimeout(playingTimeout);
                playingTimeout = null;
            }
            if (infoStartingBOX) {
                infoStartingBOX.style.display = 'none';
            }
            if (playInstanceBTN) {
                playInstanceBTN.style.display = 'flex';
            }
            if (mainBox) {
                mainBox.classList.remove('is-playing');
            }
            if (loadingContainer) {
                loadingContainer.style.display = 'flex';
                loadingContainer.style.opacity = '1';
            }
            if (playingStatus) {
                playingStatus.style.display = 'none';
                playingStatus.style.opacity = '0';
            }
            if (bar1) {
                bar1.max = 100;
                bar1.value = 0;
            }
            if (bar2) {
                bar2.max = 100;
                bar2.value = 0;
            }
            if (infoText) {
                infoText.textContent = 'Conectando...';
            }
            ipcRenderer.send('main-window-progress-reset');
        };
        launch.on('progress', (progress, size) => {
            if (finished || playingTransitionStarted)
                return;
            downloadedFiles = true;
            const percentage = size > 0
                ? Math.min(100, Math.max(0, Math.round((progress / size) * 100)))
                : 0;
            safeInstallUpdate('Descargando archivos...', percentage);
            if (infoText) {
                infoText.textContent =
                    `Descargando archivos... ${percentage}%`;
            }
            if (bar1) {
                bar1.max = size > 0 ? size : 1;
                bar1.value = size > 0
                    ? Math.min(Math.max(progress, 0), size)
                    : 0;
            }
        });
        launch.on('check', (progress, size) => {
            if (finished || playingTransitionStarted)
                return;
            verificationStarted = true;
            const percentage = size > 0
                ? Math.min(100, Math.max(0, Math.round((progress / size) * 100)))
                : 0;
            safeInstallUpdate('Verificando archivos...', percentage);
            if (infoText) {
                infoText.textContent =
                    `Verificando recursos... ${percentage}%`;
            }
            if (bar2) {
                bar2.max = size > 0 ? size : 1;
                bar2.value = size > 0
                    ? Math.min(Math.max(progress, 0), size)
                    : 0;
            }
        });
        launch.on('estimated', time => {
            console.log(`Tiempo estimado: ${time}s`);
        });
        launch.on('speed', speed => {
            console.log(`${(speed / 1067008).toFixed(2)} Mb/s`);
        });
        launch.on('patch', () => {
            if (finished || playingTransitionStarted)
                return;
            safeInstallUpdate('Preparando Minecraft...', 100);
            if (downloadedFiles && bar1) {
                bar1.value = bar1.max;
            }
            if (verificationStarted && bar2) {
                bar2.value = bar2.max;
            }
            if (infoText) {
                infoText.textContent =
                    `Abriendo ${instanceName}...`;
            }
        });
        launch.on('data', () => {
            window.lightInstanceInstalling = false;
            window.lightInstanceRunning = true;
            if (finished || playingTransitionStarted)
                return;
            playingTransitionStarted = true;
            ipcRenderer.send('light-rpc-game', { name: instanceName, version: opt.version, loader: opt.loader.type, image: options.avatarUrl || options.iconUrl || options.avatar || options.icon });
            finishInstallNotice();
            stopLoadingTimer();
            if (title) {
                title.textContent = instanceName;
            }
            if (bar1) {
                bar1.value = bar1.max;
            }
            if (bar2) {
                bar2.value = bar2.max;
            }
            if (infoText) {
                infoText.textContent = 'Iniciando Minecraft...';
            }
            if (playingTimeout !== null) {
                clearTimeout(playingTimeout);
            }
            if (loadingContainer) {
                loadingContainer.style.opacity = '0';
            }
            if (playingStatus) {
                playingStatus.style.display = 'none';
                playingStatus.style.opacity = '0';
            }
            playingTimeout = setTimeout(() => {
                playingTimeout = null;
                if (finished)
                    return;
                if (loadingContainer) {
                    loadingContainer.style.display = 'none';
                }
                if (mainBox) {
                    mainBox.classList.add('is-playing');
                }
                notify(downloadedFiles
                    ? `Instancia instalada correctamente: ${instanceName}`
                    : `Instancia ya instalada: ${instanceName}`, 'success');
                openingNoticeTimer = setTimeout(() => {
                    if (!finished && window.lightInstanceRunning) {
                        notify(`Abriendo Minecraft: ${instanceName}`, 'info');
                    }
                }, 5000);
                if (playingStatus) {
                    const statusText = playingStatus.querySelector('span');
                    if (statusText) {
                        statusText.textContent = 'Jugando';
                    }
                    playingStatus.style.display = 'block';
                    requestAnimationFrame(() => {
                        if (!finished) {
                            playingStatus.style.opacity = '1';
                        }
                    });
                }
            }, 5000);
            new logger('Minecraft', '#36b030');
        });
        launch.on('close', code => {
            finishInstallNotice();
            clearTimeout(openingNoticeTimer);
            window.lightInstanceInstalling = false;
            window.lightInstanceRunning = false;
            ipcRenderer.send('light-rpc-game', null);
            if (finished)
                return;
            finished = true;
            resetLoadingUI();
            new logger(pkg.name, '#7289da');
        });
        launch.on('error', error => {
            finishInstallNotice();
            clearTimeout(openingNoticeTimer);
            window.lightInstanceInstalling = false;
            window.lightInstanceRunning = false;
            ipcRenderer.send('light-rpc-game', null);
            if (finished)
                return;
            finished = true;
            new popup().openPopup({
                title: 'Error',
                content: error?.error ||
                    error?.message ||
                    String(error),
                color: 'red',
                options: true
            });
            resetLoadingUI();
            new logger(pkg.name, '#7289da');
        });
        if (title) {
            title.textContent = instanceName;
        }
        if (playInstanceBTN) {
            playInstanceBTN.style.display = 'none';
        }
        if (infoStartingBOX) {
            infoStartingBOX.style.display = 'block';
        }
        if (mainBox) {
            mainBox.classList.remove('is-playing');
        }
        if (loadingContainer) {
            loadingContainer.style.display = 'flex';
            loadingContainer.style.opacity = '1';
        }
        if (playingStatus) {
            playingStatus.style.opacity = '0';
            playingStatus.style.display = 'none';
        }
        if (bar1) {
            bar1.max = 100;
            bar1.value = 0;
        }
        if (bar2) {
            bar2.max = 100;
            bar2.value = 0;
        }
        if (infoText) {
            infoText.textContent = 'Conectando...';
        }
        if (startImg) {
            const avatar = options.avatarUrl ||
                options.avatar ||
                options.iconUrl ||
                options.icon ||
                options.backgroundUrl ||
                options.background;
            startImg.onerror = () => {
                startImg.onerror = null;
                startImg.src = 'assets/images/instancias/logo.png';
            };
            startImg.src =
                avatar ||
                    'assets/images/instancias/logo.png';
        }
        startLoadingTimer();
        ipcRenderer.send('main-window-progress-load');
        try {
            console.log('Iniciando Minecraft:', instanceName);
            const maybePromise = launch.Launch(opt);
            if (maybePromise &&
                typeof maybePromise.then === 'function') {
                await maybePromise;
            }
            console.log('Proceso de lanzamiento invocado correctamente');
        }
        catch (launchErr) {
            finishInstallNotice();
            clearTimeout(openingNoticeTimer);
            window.lightInstanceInstalling = false;
            window.lightInstanceRunning = false;
            ipcRenderer.send('light-rpc-game', null);
            if (finished)
                return;
            finished = true;
            console.error('Error al lanzar Minecraft:', launchErr);
            new popup().openPopup({
                title: 'Error al lanzar',
                content: launchErr?.message ||
                    String(launchErr),
                color: 'red',
                options: true
            });
            resetLoadingUI();
        }
    }
    getdate(e) {
        const date = new Date(e);
        const year = date.getFullYear();
        const month = date.getMonth() + 1;
        const day = date.getDate();
        const allMonth = [
            'Enero',
            'Febrero',
            'Marzo',
            'Abril',
            'Mayo',
            'Junio',
            'Julio',
            'Agosto',
            'Septiembre',
            'Octubre',
            'Noviembre',
            'Diciembre'
        ];
        return {
            year,
            month: allMonth[month - 1],
            day
        };
    }
}
export default Home;

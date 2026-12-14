/**
 * @author DevAlex
 * @license CC-BY-NC 4.0 - https://creativecommons.org/licenses/by-nc/4.0
 */
const pkg = require('../package.json');
const nodeFetch = require("node-fetch");
let url = pkg.user ? `${pkg.url}/${pkg.user}` : pkg.url;
let config = `${url}/launcher/config-launcher/config.json`;
class Config {
    GetConfig() {
        return new Promise((resolve, reject) => {
            nodeFetch(config, { timeout: 15000 }).then(async (config) => {
                if (config.status === 200)
                    return resolve(config.json());
                else
                    return reject({ error: { code: config.statusText, message: 'server not accessible' } });
            }).catch(error => {
                return reject({ error });
            });
        });
    }
    getInstanceList() {
        if (!this.pendingInstances) this.pendingInstances = this.fetchInstances().finally(() => { this.pendingInstances = null; });
        return this.pendingInstances;
    }
    async fetchInstances() {
        let urlInstance = `${url}/files`;
        const response = await nodeFetch(urlInstance, { timeout: 15000 });
        if (!response.ok) throw new Error(`Instances HTTP ${response.status}`);
        const instances = await response.json();
        if (!instances || typeof instances !== 'object') throw new Error('Invalid instances response');
        const instancesList = Object.entries(instances).map(([name, data]) => {
            if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid instance: ' + name);
            return { ...data, name };
        });
        return instancesList;
    }

}
export default new Config;

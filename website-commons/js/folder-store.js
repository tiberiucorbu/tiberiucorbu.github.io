
export class FolderStore {
    static DB_NAME = 'tc-folder-store';
    static STORE_NAME = 'handles';
    static KEY = 'recording-folder';

    static async getDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.DB_NAME, 1);
            request.onupgradeneeded = () => {
                if (!request.result.objectStoreNames.contains(this.STORE_NAME)) {
                    request.result.createObjectStore(this.STORE_NAME);
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    static async getHandle(key = this.KEY) {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(this.STORE_NAME, 'readonly');
                const request = transaction.objectStore(this.STORE_NAME).get(key);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
        } catch (e) {
            console.error('Failed to get handle from IDB', e);
            return null;
        }
    }

    static async setHandle(handle, key = this.KEY) {
        const db = await this.getDB();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.STORE_NAME, 'readwrite');
            const request = transaction.objectStore(this.STORE_NAME).put(handle, key);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    static async clearHandle(key = this.KEY) {
        const db = await this.getDB();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.STORE_NAME, 'readwrite');
            const request = transaction.objectStore(this.STORE_NAME).delete(key);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    static async verifyPermission(handle, withPrompt = false) {
        if (!handle) return false;
        const options = {};
        if (withPrompt) options.mode = 'readwrite';
        
        if ((await handle.queryPermission(options)) === 'granted') {
            return true;
        }
        if (withPrompt && (await handle.requestPermission(options)) === 'granted') {
            return true;
        }
        return false;
    }
}

export function generateFilename(what, ext) {
    const now = new Date();
    const datePart = now.getFullYear().toString() + 
                     (now.getMonth() + 1).toString().padStart(2, '0') + 
                     now.getDate().toString().padStart(2, '0');
    const timePart = now.getHours().toString().padStart(2, '0') + 
                     now.getMinutes().toString().padStart(2, '0') + 
                     now.getSeconds().toString().padStart(2, '0');
    const timestamp = `${datePart}-${timePart}`;
    const sanitizedWhat = what.toLowerCase().replace(/[^a-z0-9]/g, '_').substring(0, 30);
    return `${timestamp}-${sanitizedWhat}.${ext}`;
}

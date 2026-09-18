// Functions: Save, Load, Search


class StorageService {
    constructor(db) {
        this.db = db;
    }


    saveIngredient({name, unit, expiry, inStock, expirationDuration}) {
        const transaction = this.db.transaction('ingredients', 'readwrite');
        const store = transaction.objectStore('ingredients');
        const ingredient = {name, unit, expiry, inStock, expirationDuration};


        return new Promise((resolve, reject) => {
            const request = store.add(ingredient);
            request.onsuccess = res;
            request.onerror = rej;
        });
    }


    addToStock({name, quantity, expiry}) {
        const transaction = this.db.transaction('ingredients', 'readwrite');
        const store = transaction.objectStore('ingredients');

        const request = store.openCursor();
        request.onsuccess = event => {
            const cursor = event.target.result;
            if (cursor) {
                if (cursor.value.name.toLowerCase() === name.toLowerCase()) {
                    const updatedIngredient = {...cursor.value};
                    updatedIngredient.inStock += quantity; // Increment inStock
                    updatedIngredient.expiry = expiry; // Update the expiry date
                    cursor.update(updatedIngredient);
                    updatedIngredient;
                }
                cursor.continue();
            }
        };
        request.onerror = () => console.error('Error updating stock.');
    }

    removeFromStock(name, quantity) {

        const transaction = db.transaction('ingredients', 'readwrite');
        const store = transaction.objectStore('ingredients');

        const request = store.openCursor();
        request.onsuccess = event => {
            const cursor = event.target.result;
            if (cursor) {
                if (cursor.value.name.toLowerCase() === name.toLowerCase()) {
                    const updatedIngredient = {...cursor.value};
                    if (updatedIngredient.inStock > quantity) {
                        updatedIngredient.inStock -= quantity; // Decrement inStock
                        cursor.update(updatedIngredient);
                        console.log('Stock reduced:', updatedIngredient);
                    } else {
                        // cursor.delete(); // Remove item when stock is depleted
                        console.log('Ingredient removed from inventory:', cursor.value.name);
                    }
                }
                cursor.continue();
            }
        };
        request.onerror = () => console.error('Error removing stock.');
    }

    checkExpiredItems() {

        const transaction = db.transaction('ingredients', 'readonly');
        const store = transaction.objectStore('ingredients');

        const expiredItems = [];
        const now = Date.now();

        const request = store.openCursor();
        request.onsuccess = event => {
            const cursor = event.target.result;
            if (cursor) {
                const expiryDate = new Date(cursor.value.expiry).getTime();
                if (expiryDate < now) {
                    expiredItems.push(cursor.value);
                }
                cursor.continue();
            } else {
                console.log('Expired items:', expiredItems);
            }
        };
        request.onerror = () => console.error('Error checking expired items.');
    }

    checkItemsCloseToExpiry(thresholdInDays) {

        const transaction = db.transaction('ingredients', 'readonly');
        const store = transaction.objectStore('ingredients');

        const closeToExpiryItems = [];
        const now = Date.now();
        const thresholdMillis = thresholdInDays * 24 * 60 * 60 * 1000; // Convert threshold to milliseconds

        const request = store.openCursor();
        request.onsuccess = event => {
            const cursor = event.target.result;
            if (cursor) {
                const ingredient = cursor.value;
                const expiryDate = new Date(ingredient.expiry).getTime();

                // Check if the item is close to expiry
                if (expiryDate > now && expiryDate <= now + thresholdMillis) {
                    closeToExpiryItems.push(ingredient);
                }
                cursor.continue();
            } else {
                console.log('Ingredients close to expiry:', closeToExpiryItems);
            }
        };
        request.onerror = () => console.error('Error checking items close to expiry.');
    }


// Save Recipe Plan function
    saveRecipePlan({scheduleDate, ingredients, steps, cooking}) {

        const transaction = db.transaction('recipePlans', 'readwrite');
        const store = transaction.objectStore('recipePlans');
        const recipePlan = {
            scheduleDate,
            ingredients, // Array of ingredient names or IDs
            steps,       // Array of steps
            cooking      // Array of temperature & time objects
        };

        const request = store.add(recipePlan);
        request.onsuccess = () => console.log('Recipe Plan saved:', recipePlan);
        request.onerror = () => console.error('Error saving recipe plan');
    }

// Load Ingredients function
    loadIngredients() {

        const transaction = db.transaction('ingredients', 'readonly');
        const store = transaction.objectStore('ingredients');

        const request = store.getAll();
        request.onsuccess = event => console.log('Ingredients:', event.target.result);
        request.onerror = () => console.error('Error loading ingredients');
    }

// Load Recipe Plans function
    loadRecipePlans() {

        const transaction = db.transaction('recipePlans', 'readonly');
        const store = transaction.objectStore('recipePlans');

        const request = store.getAll();
        request.onsuccess = event => console.log('Recipe Plans:', event.target.result);
        request.onerror = () => console.error('Error loading recipe plans');
    }

// Search Ingredient function (by name)
    searchIngredient(name) {

        const transaction = db.transaction('ingredients', 'readonly');
        const store = transaction.objectStore('ingredients');

        const index = store.openCursor(); // Iterate through all
        const results = [];

        index.onsuccess = event => {
            const cursor = event.target.result;
            if (cursor) {
                if (cursor.value.name.toLowerCase().includes(name.toLowerCase())) {
                    results.push(cursor.value);
                }
                cursor.continue();
            } else {
                console.log('Search results for ingredients:', results);
            }
        };

        index.onerror = () => console.error('Error searching ingredient.');
    }

// Search Recipe Plan function (by scheduleDate)
    searchRecipePlan(scheduleDate) {

        const transaction = db.transaction('recipePlans', 'readonly');
        const store = transaction.objectStore('recipePlans');

        const index = store.openCursor(); // Iterate through all
        const results = [];

        index.onsuccess = event => {
            const cursor = event.target.result;
            if (cursor) {
                if (cursor.value.scheduleDate === scheduleDate) {
                    results.push(cursor.value);
                }
                cursor.continue();
            } else {
                console.log('Recipe Plans for date:', scheduleDate, results);
            }
        };

        index.onerror = () => console.error('Error searching recipe plan.');
    }


}

export async function openDB() {
    // IndexedDB Setup
    const dbRequest = indexedDB.open('MealPlannerDB', 1);

    dbRequest.onupgradeneeded = event => {
        const db = event.target.result;

        // Create Object Stores
        if (!db.objectStoreNames.contains('ingredients')) {
            db.createObjectStore('ingredients', {keyPath: 'id', autoIncrement: true});
        }
        if (!db.objectStoreNames.contains('recipePlans')) {
            db.createObjectStore('recipePlans', {keyPath: 'id', autoIncrement: true});
        }
    };
    return new Promise((res, rej) => {


        dbRequest.onerror = () => console.error('Error opening IndexedDB.');

        dbRequest.onsuccess = event => {
            const db = event.target.result;
            console.log('IndexedDB initialized.');
            return new StorageService(db)
            // Add functions available for interaction once DB is initialized
        };

    })

    return {}
}
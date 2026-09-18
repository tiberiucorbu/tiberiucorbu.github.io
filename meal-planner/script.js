import "storage.js";

// Tab Switching Logic
const tabs = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');

tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    // Remove active class from all tabs
    tabs.forEach(t => t.classList.remove('active'));

    // Hide all tab contents
    tabContents.forEach(content => content.classList.remove('active'));

    // Add active class to clicked tab and show the corresponding content
    tab.classList.add('active');
    document.getElementById(tab.dataset.tab).classList.add('active');
  });
});

// Select DOM Elements (Meal Planner, Inventory Tracker, Shopping List Logic)
const inventoryForm = document.getElementById('inventory-form');
const inventoryList = document.getElementById('inventory-list');
const mealForm = document.getElementById('meal-form');
const mealPlan = document.getElementById('meal-plan');
const shoppingList = document.getElementById('shopping-list-list');
const generateShoppingList = document.getElementById('generate-shopping-list');

// Load Data from Local Storage
let inventory = JSON.parse(localStorage.getItem('inventory')) || [];
let mealPlanData = JSON.parse(localStorage.getItem('mealPlan')) || [];

// Render Inventory
function renderInventory() {
  inventoryList.innerHTML = '';
  inventory.forEach((item, index) => {
    const li = document.createElement('li');
    li.textContent = item;
    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = 'X';
    deleteBtn.style.marginLeft = '10px';
    deleteBtn.addEventListener('click', () => {
      inventory.splice(index, 1);
      updateLocalStorage('inventory', inventory);
      renderInventory();
    });
    li.appendChild(deleteBtn);
    inventoryList.appendChild(li);
  });
}

// Render Meal Plan
function renderMealPlan() {
  mealPlan.innerHTML = '';
  mealPlanData.forEach((recipe, index) => {
    const li = document.createElement('li');
    li.textContent = `${recipe.name}: ${recipe.ingredients.join(', ')}`;
    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = 'X';
    deleteBtn.style.marginLeft = '10px';
    deleteBtn.addEventListener('click', () => {
      mealPlanData.splice(index, 1);
      updateLocalStorage('mealPlan', mealPlanData);
      renderMealPlan();
    });
    li.appendChild(deleteBtn);
    mealPlan.appendChild(li);
  });
}

// Add Inventory Item
inventoryForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const ingredient = document.getElementById('ingredient').value.trim();
  if (ingredient) {
    inventory.push(ingredient);
    updateLocalStorage('inventory', inventory);
    renderInventory();
    inventoryForm.reset();
  }
});

// Add Meal Plan Item
mealForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const recipeName = document.getElementById('recipe-name').value.trim();
  const recipeIngredients = document.getElementById('recipe-ingredients').value.trim().split(',');
  if (recipeName && recipeIngredients.length) {
    mealPlanData.push();
    saveRecipePlan({ name: recipeName, ingredients: recipeIngredients })
	
    renderMealPlan();
    mealForm.reset();
  }
});

// Generate Shopping List
generateShoppingList.addEventListener('click', () => {
  const missingIngredients = [];
  mealPlanData.forEach((recipe) => {
    recipe.ingredients.forEach((ingredient) => {
      if (!inventory.includes(ingredient.trim())) {
        missingIngredients.push(ingredient.trim());
      }
    });
  });

  shoppingList.innerHTML = '';
  [...new Set(missingIngredients)].forEach((item) => {
    const li = document.createElement('li');
    li.textContent = item;
    shoppingList.appendChild(li);
  });
});

// Update Local Storage
function updateLocalStorage(key, data) {
  localStorage.setItem(key, JSON.stringify(data));
}

// Initialize App
renderInventory();
renderMealPlan();
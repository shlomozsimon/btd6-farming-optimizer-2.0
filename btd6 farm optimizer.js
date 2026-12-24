/*
             ____  _____  ____    __   
            | __ )|_   _||  _ \  / /_  
            |  _ \  | |  | | | ||  _ \ 
            | |_) | | |  | |_| || (_) |
            |____/  |_|  |____/  \___/ 

          coder: Shlomo Simon

          BTD6 Optimal Farming & Boss Progression Simulator
          Update log:
          11/29/2026 - Combined Modules 1-4 into clean, modular JavaScript
                     - Moved all constants and global variables to the top
                     - Split complex math into small, easy-to-read subfunctions
          12/7/2026  - fixed some bugs as well as verfied all the data inside the code is correct and up to date with the current version of the game (note: did not add bloonscrapper despite being a farming tower)
          12/10/2026 - update the range buff logic function
                     - reworked discount logic to be more accurate and reflect the current state of the game
          12/24/2026 - started on fixing a few knowen bugs aa well as start the set up for mk
                     - had AI add documentation so it might not be 100% acurate i will continue to fix it if i find any issues in the future
*/

// ==================== 1. CONSTANTS ====================

// --- Game & Map Settings ---
/** @type {string} Active game difficulty used by cost calculations. */
var DIFFICULTY = "Hard";        // Game difficulty: "Easy", "Medium", "Hard", or "Impoppable"
/** @type {string} Hero selected for this simulation. */
var HERO_CHOICE = "Obyn";       // Active hero: "Obyn", "Benjamin", "Geraldo", or "None"
/** @type {string} Round set whose RBE overrides are applied by getRoundData. */
var ROUND_MODE = "Bloonarius";  // Wave set: "Standard", "ABR", "Bloonarius", "Lych", "Vortex", "Dreadbloon", "Phayze", "Blastapopoulos"
/** @type {number} Fraction of eligible bloons captured by income-generating traps or effects. */
var CAPTURE_RATE = 0.25;        // Percent of bloons captured by traps/alchemists (0.25 = 25%)
/** @type {number} Base cash available when the simulation begins. */
var STARTING_CASH = 1000;       // Starting money on Round 1
/** @type {number} Number of co-op players; shared cash calculations are divided by this value. */
var COOP_PLAYERS = 1;           // amount of co-op players there are (effects trade empire and debt)

// --- Map Footprint Limits ---
/** @type {number} Total modeled land-placement capacity of the map. */
var MAX_LAND_SPACE = 56800;     // Maximum land space units on a standard map
/** @type {number} Total modeled water-placement capacity of the map. */
var MAX_WATER_SPACE = 2560;     // Maximum water space units on a standard map

// --- Boss Target Rounds (1 round before each Boss spawns) ---
/** @type {number[]} Rounds immediately before each boss spawn, used as investment deadlines. */
var BOSS_ROUNDS = [39, 59, 79, 99, 119]; // Round 40 = Tier 1 Boss, Round 60 = Tier 2 Boss, Round 80 = Tier 3 Boss, Round 100 = Tier 4 Boss, Round 120 = Tier 5 Boss

// --- Pricing & Sellback Multipliers ---
/** @type {Object<string, number>} Cost multipliers keyed by game difficulty. */
var DIFFICULTY_MULTIPLIERS = {
    "Easy": 0.85,
    "Medium": 1.00,
    "Hard": 1.08,
    "Impoppable": 1.20
};
/** @type {number} Combined multiplier for the modeled Farm/Village Monkey Knowledge discounts. */
var FARM_VILLAGE_MK_DISCOUNT = 0.93; // 5% Better Deals MK + 2% Flat Pack MK = 7% off (0.93x)
/** @type {number} Default tower sellback fraction before tower-specific bonuses. */
var BASE_SELL_RATE = 0.77;           // Standard sellback rate (70% base + 7% MK)
/** @type {number} Sellback fraction used for Banana Farm crosspaths with Banana Salvage. */
var SALVAGE_SELL_RATE = 0.87;        // Bottom-path Banana Salvage sellback rate (+10%)
/** @type {number} Maximum sellback fraction permitted by the simulation. */
var MAX_SELL_RATE = 0.95;            // Hard cap on sellback rate in BTD6 (95%)
/** @type {number} Running count of Favored Trades bonuses detected during sell-rate evaluation. */
var favoredCount = 0;                // Counter for Favored Trades stacks
/** @type {number} Maximum Favored Trades bonus stacks included in the sell-rate calculation. */
var maxFavoredCount = 3;             // Maximum of 3 Favored Trades stacks
/** @type {number} Running count of village discount stacks detected during cost evaluation. */
var villagePerstacks = 0;            // Counter for village discount stacks
/** @type {number} Maximum village discount stacks intended by the current configuration. */
var villagesmaxtacks = 3;            // Maximum of 3 village discount stacks

// --- Weight & Space Valuation Constants ---
/** @type {number} Estimated cash-equivalent value assigned to one unit of map space. */
var SHADOW_PRICE_PER_SPACE = 25.0;   // Virtual dollar value of 1 unit of map space (~$22,012 BRF / 900 space)
/** @type {number} Exponent controlling how quickly map congestion increases as placement space fills. */
var CONGESTION_EXPONENT = 2;         // Exponent k for map congestion curve: alpha = (Used / Max)^k
/** @type {number} Estimated fraction of a circular area that can be occupied by target towers. */
var PACKING_EFFICIENCY = 0.78;       // Circle-packing efficiency (78% of area can be filled by circles)

// --- Range Buff Multipliers ---
/** @type {Object<string, number>} Configured range bonuses and maximum stack counts used by getEffectiveRange. */
var RANGE_BUFFS = {
    skywardenPerStack: 3,   // +3 units of range per Top-Path Mermonkey stack
    skywardenMaxStacks: 3,     // Maximum of 3 skywarden range stacks
    villageBiggerRadius: 0.10, // +10% range from 1-x-x Monkey Village
    alchStrongerStim: 0.10,    // +10% range from 4-x-x Alchemist
    alchPermaBrew: 0.15,       // +15% range from 5-x-x Permanent Brew
    supportTemple: 0.20,       // +20% range from 4-x-x Support Temple
    trueSunGod: 0.20,          // +20% additional range from 5-x-x True Sun God
    desperadoTakeAim: 0.50,    // +50% range from Middle-Path Desperado ability
    obynDruidRange: 0.40       // +40% range to Druids from Obyn Level 5+
};

// --- Base Tower Costs & Dimensions (Medium Difficulty) ---
// Each entry stores: prefix, placement ("land"/"water"/"hybrid"), space, baseRange, base cost, and 5 tier costs per path
/**
 * Base configuration for every modeled income/support tower.
 * Each entry contains its catalog prefix, placement type, footprint, base range,
 * medium-difficulty base price, and per-tier upgrade prices for all three paths.
 * @type {Object<string, Object>}
 */
var TOWER_BASE_COSTS = {
    "Banana Farm": {
        prefix: "farm", placement: "land", space: 900, range: 40, base: 1250,
        top:[500, 600, 3000, 19000, 115000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[300, 800, 3650, 7200, 100000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [250, 400, 2700, 15000, 70000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Druid Monkey": {
        prefix: "druid", placement: "land", space: 49, range: 35, base: 400,
        top:[350, 850, 1700, 4500, 60000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[250, 350, 1050, 4900, 35000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [100, 300, 600, 2500, 45000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Monkey Village": {
        prefix: "village", placement: "land", space: 400, range: 40, base: 1200,
        top:[400, 1500, 800, 2500, 25000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[250, 2000, 7500, 20000, 40000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [500, 500, 10000, 3000, 5000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Monkey Buccaneer": {
        prefix: "boat", placement: "water", space: 64, range: 49, base: 475,
        top:[275, 325, 3450, 8000, 26000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[550, 500, 900, 3900, 29000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [200, 350, 2400, 5500, 23000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Sniper Monkey": {
        prefix: "sniper", placement: "land", space: 36, range: 999, base: 333,
        top:[350, 1300, 2200, 6300, 32000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[250, 450, 2100, 7600, 12000],
        bot: [400, 400, 3500, 4100, 14000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Engineer Monkey": {
        prefix: "engi", placement: "land", space: 49, range: 40, base: 400,
        top:[500, 400, 575, 2500, 32000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[250, 350, 900, 13500, 72000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [450, 220, 450, 3600, 54000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Alchemist Monkey": {
        prefix: "alch", placement: "land", space: 49, range: 45, base: 550,
        top:[250, 350, 1400, 2850, 48000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[250, 475, 2800, 4200, 45000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [650, 450, 1000, 2750, 40000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Heli Pilot": {
        prefix: "heli", placement: "land", space: 729, range: 999, base: 1520,
        top:[800, 500, 1450, 20000, 45000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[300, 600, 3500, 9500, 30000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [250, 350, 3000, 8500, 35000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Desperado": {
        prefix: "desp", placement: "land", space: 49, range: 42, base: 300,
        top:[200, 200, 12009, 5800, 16500], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[150, 350, 3000, 6000, 42000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [250, 350, 1200, 4500, 35000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Super Monkey": {
        prefix: "super", placement: "hybrid", space: 400, range: 50, base: 2500,
        top:[2000, 2500, 20000, 100000, 500000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[1500, 1900, 7500, 25000, 70000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [3000, 1200, 5600, 60000, 200000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    },
    "Skywarden": {
        prefix: "sky", placement: "land", space: 49, range: 38, base: 425,
        top:[140, 175, 1200, 3000, 19000], // upgrade costs for top path each data is equevalent to one tier of upgrades
        mid:[175, 275, 2500, 3500, 32000], // upgrade costs for middle path each data is equevalent to one tier of upgrades
        bot: [150, 250, 1500, 3900, 20000] // upgrade costs for bottom path each data is equevalent to one tier of upgrades
    }
};

// --- Hero Base Stats ---
/** @type {Object<string, Object>} Base placement and stat data for supported heroes. */
var HERO_CATALOG = {
    "Obyn": { name: "Obyn Greenfoot", baseCost: 650, space: 49, baseRange: 43, placement: "land" },
    "Benjamin": { name: "Benjamin", baseCost: 1200, space: 49, baseRange: 30, placement: "land" },
    "Geraldo": { name: "Geraldo", baseCost: 700, space: 49, baseRange: 38, placement: "land" }
};

// ==================== 2. GLOBAL VARIABLES ====================

// --- Tower Bans & Upgrade Restrictions ---

/**
 * Controls which towers and upgrade paths the optimizer is allowed to use.
 *
 * Each tower has four restriction settings:
 * - tower: Set to true to completely ban the tower from being used.
 * - top: Highest permitted upgrade tier on the top path (0-5).
 * - middle: Highest permitted upgrade tier on the middle path (0-5).
 * - bottom: Highest permitted upgrade tier on the bottom path (0-5).
 *
 * Setting a path limit to 0 prevents upgrades on that path.
 * Setting a path limit to 5 allows the path to reach Tier 5.
 *
 * @type {Object<string, {tower: boolean, top: number, middle: number, bottom: number}>}
 */
var TOWER_BANS = {
    "Banana Farm": {tower: false, top: 5, middle: 5, bottom: 5},
    "Druid Monkey": {tower: false, top: 5, middle: 5, bottom: 5},
    "Monkey Village": {tower: false, top: 5, middle: 5, bottom: 5},
    "Monkey Buccaneer": {tower: false, top: 5, middle: 5, bottom: 5},
    "Sniper Monkey": {tower: false, top: 5, middle: 5, bottom: 5},
    "Engineer Monkey": {tower: false, top: 5, middle: 5, bottom: 5},
    "Alchemist Monkey": {tower: false, top: 5, middle: 5, bottom: 5},
    "Heli Pilot": {tower: false, top: 5, middle: 5, bottom: 5},
    "Desperado": {tower: false, top: 5, middle: 5, bottom: 5},
    "Super Monkey": {tower: false, top: 5, middle: 5, bottom: 5},
    "Skywarden": {tower: false, top: 5, middle: 5, bottom: 5}
};

/**
 * Sets the maximum number of each tower type that the optimizer is allowed
 * to place on the map.
 *
 * The key must match the tower's name in TOWER_BASE_COSTS.
 * A value of 999 effectively allows unlimited placement for normal simulations.
 *
 * @type {Object<string, number>}
 */
var TOWER_LIMIT = {
    "Banana Farm": 999,
    "Druid Monkey": 999,
    "Monkey Village": 999,
    "Monkey Buccaneer": 999,
    "Sniper Monkey": 999,
    "Engineer Monkey": 999,
    "Alchemist Monkey": 999,
    "Heli Pilot": 999,
    "Desperado": 999,
    "Super Monkey": 999,
    "Skywarden": 999,
    "glaobal": 999
};

// --- Standard Rounds 1-120 Wave Table ---
// Format: [baseRBE, roundDurationSeconds, leadBloonCount, moabLayerRBE]
// Index 0 is null so Round 1 is at index 1
/**
 * Standard-mode round data indexed directly by round number.
 * Each populated entry is [base RBE, duration in seconds, lead count, MOAB-layer RBE].
 * Index zero is intentionally null so that round N is stored at index N.
 * @type {Array<null|number[]>}
 */
var BASE_ROUNDS = [null,
    [20, 17.5, 0, 0], [35, 19.0, 0, 0], [35, 16.7, 0, 0], [73, 17.3, 0, 0], [59, 16.5, 0, 0],
    [45, 18.7, 0, 0], [75, 26.8, 0, 0], [92, 28.9, 0, 0], [90, 19.0, 0, 0], [204, 48.0, 0, 0],
    [78, 19.2, 0, 0], [76, 17.4, 0, 0], [119, 32.2, 0, 0], [145, 21.0, 0, 0], [136, 18.5, 0, 0],
    [92, 16.0, 0, 0], [32, 5.0, 0, 0], [240, 26.8, 0, 0], [91, 15.8, 0, 0], [66, 5.3, 0, 0],
    [314, 18.1, 0, 0], [176, 8.0, 0, 0], [154, 6.8, 0, 0], [3, 9.0, 0, 0], [125, 21.1, 0, 0],
    [347, 14.5, 0, 0], [535, 28.0, 0, 0], [138, 5.0, 6, 0], [260, 15.3, 0, 0], [207, 13.1, 9, 0],
    [230, 15.9, 0, 0], [765, 28.0, 0, 0], [33, 25.3, 0, 0], [675, 36.0, 0, 0], [571, 24.0, 0, 0],
    [790, 21.0, 0, 0], [462, 43.5, 7, 0], [991, 32.0, 8, 0], [1160, 38.0, 0, 0], [616, 12.0, 0, 616],
    [2040, 46.2, 0, 0], [517, 11.6, 0, 0], [1202, 18.0, 0, 0], [1150, 22.0, 0, 0], [1284, 35.0, 0, 0],
    [948, 16.0, 0, 0], [3824, 42.0, 0, 0], [2010, 30.0, 0, 0], [1970, 45.0, 0, 0], [1252, 25.0, 0, 1232],
    [1040, 20.0, 0, 0], [1807, 24.0, 0, 1232], [1898, 22.0, 0, 1848], [4872, 35.0, 0, 1232], [5296, 29.8, 0, 616],
    [2026, 25.0, 0, 616], [5392, 38.0, 0, 1232], [6160, 40.0, 0, 6160], [3350, 32.0, 10, 0], [3164, 18.0, 0, 3164],
    [5298, 25.0, 0, 1848], [2942, 22.0, 0, 1848], [14418, 38.0, 12, 0], [20832, 32.0, 0, 20832], [9348, 30.0, 0, 8176],
    [13888, 26.0, 0, 13888], [44828, 35.0, 0, 44828], [18984, 7.9, 0, 18984], [7120, 25.0, 20, 0], [2120, 22.0, 0, 0],
    [34760, 30.0, 0, 31640], [29736, 32.0, 0, 29736], [18648, 28.0, 0, 18648], [29036, 25.0, 0, 29036], [23788, 35.0, 14, 23788],
    [6240, 15.0, 0, 0], [23212, 59.0, 0, 23212], [25632, 90.0, 0, 3164], [44296, 45.0, 0, 44296], [16644, 20.0, 0, 16644],
    [45120, 30.0, 0, 45120], [71256, 35.0, 0, 71256], [94920, 40.0, 0, 94920], [98216, 38.0, 0, 98216], [71256, 10.0, 0, 71256],
    [83220, 32.0, 0, 83220], [58576, 10.0, 0, 58576], [91896, 25.0, 0, 91896], [114384, 20.7, 0, 114384], [35748, 11.9, 0, 35748],
    [224856, 30.0, 0, 224856], [73504, 35.0, 0, 73504], [17776, 25.0, 0, 17776], [178984, 40.0, 0, 178984], [26740, 32.0, 0, 26740],
    [150488, 45.0, 0, 150488], [58576, 15.0, 0, 58576], [228072, 30.0, 0, 228072], [21768, 18.0, 0, 21768], [55760, 15.0, 0, 55760],
    [68500, 28.0, 0, 68500], [73500, 30.0, 0, 73500], [32000, 22.0, 0, 32000], [138000, 35.0, 0, 138000], [91800, 25.0, 0, 91800],
    [201000, 33.5, 0, 201000], [36000, 28.0, 0, 36000], [389000, 40.0, 0, 389000], [126000, 30.0, 0, 126000], [75000, 36.0, 0, 75000],
    [334560, 18.5, 0, 334560], [146000, 20.0, 0, 146000], [292880, 21.5, 0, 292880], [48000, 25.0, 0, 48000], [356000, 38.0, 0, 356000],
    [60000, 22.0, 0, 60000], [446080, 42.0, 0, 446080], [410000, 30.0, 0, 410000], [278800, 35.0, 0, 278800], [334560, 30.0, 0, 334560]
];

// --- Game Mode RBE Overrides ---
//note: the abr data is only place holder for now
/** @type {Object<string, Object<number, number>>} Per-mode round RBE overrides; missing rounds use BASE_ROUNDS. */
var MODE_OVERRIDES = {
    "Standard": {},
    "ABR": {
        1: 28, 2: 46, 3: 58, 4: 94, 5: 85, 6: 72, 7: 112, 8: 135, 9: 140, 10: 260,
        24: 45, 28: 245, 30: 320, 39: 1680, 40: 1232, 50: 2504, 60: 6328, 80: 33288, 100: 111520
    },
    "Bloonarius": { 40: 520, 60: 3696, 80: 18984, 100: 71472 },
    "Lych": { 40: 520, 60: 3696, 80: 18984, 100: 71472 },
    "Vortex": { 5: 79, 12: 105, 24: 4, 30: 247, 40: 616, 60: 3164, 80: 16644, 100: 55760 },
    "Dreadbloon": { 28: 156, 30: 234, 35: 856, 39: 2300, 40: 1172, 60: 3608, 80: 27908, 100: 55760 },
    "Phayze": { 40: 520, 60: 3696, 80: 18984, 100: 71472 },
    "Blastapopoulos": { 40: 520, 60: 3696, 80: 18984, 100: 71472 }
};
// User-defined defense spending & protected hybrid towers
/**
 * @type {Array<Object>}
 * Scripted defense purchases and sales by round. Positive spend buys defense;
 * negative spend represents planned sale proceeds. hybridId/count can lock
 * specified placed towers so the optimizer does not sell them.
 */
var DEFENSE_PLAN = [
    { round: 1, spend: 200, hybridId: null, count: 0 },
    { round: 6, spend: 215, hybridId: null, count: 0 },
    { round: 15, spend: 520, hybridId: null, count: 0 },
    { round: 24, spend: 450, hybridId: null, count: 0 },
    { round: 33, spend: 4428, hybridId: "engi_004", count: 1 }, // Buy & lock 1x Bloon Trap
    { round: 40, spend: 16500, hybridId: null, count: 0 }, // Tier 1 Boss defense
    { round: 44, spend: -12800, hybridId: null, count: 0 }, // Sell T1 defense
    { round: 60, spend: 68000, hybridId: null, count: 0 }, // Tier 2 Boss defense
    { round: 65, spend: -52500, hybridId: null, count: 0 }, // Sell T2 defense
    { round: 80, spend: 245000, hybridId: null, count: 0 }, // Tier 3 Boss defense
    { round: 85, spend: -190000, hybridId: null, count: 0 }, // Sell T3 defense
    { round: 100, spend: 580000, hybridId: null, count: 0 }, // Tier 4 Boss defense
    { round: 105, spend: -445000, hybridId: null, count: 0 }  // Sell T4 defense
];
// --- Generated Tower Dictionary (Populated at startup) ---
/** @type {Object<string, Object>} Generated lookup table of legal tower crosspaths, keyed by IDs such as farm_200. */
/**
 * Generated tower records use the following common fields:
 * id, towerType, path, name, t, m, b, tier, placement, baseCost,
 * baseIncome, space, baseRange, sellRate, and isT5.
 * @type {Object<string, Object>}
 */
var TOWER_CATALOG = {};
// --- Live Board Memory Tracker ---
/**
 * @type {Object}
 * Mutable state of the simulated board, including cash, occupied space,
 * tower counts, protected defenses, hero progression, and bank-related values.
 */
/**
 * Board-state field reference:
 * cash: available money; landUsed/waterUsed: occupied placement area;
 * towers: placed count by catalog ID; protectedDefense: count protected from auto-selling;
 * hero: selected hero and progression; bankBalance/imfDebt: bank state;
 * opolisSacrificedValue: tracked sacrifice value for Monkeyopolis calculations.
 */
var boardMemory = {
    cash: STARTING_CASH,
    landUsed: 0,
    waterUsed: 0,
    towers: {},           // Count of every tower crosspath currently placed (e.g., "farm_200": 2)
    protectedDefense: {}, // Count of towers locked as defense (cannot be auto-sold)
    hero: { id: HERO_CHOICE, placed: false, level: 3, xp: 1000 },
    bankBalance: 0,
    imfDebt: 0,
    opolisSacrificedValue: 0
};
// --- Simulation Output Logs ---
/** @type {Array<Object>} Per-round records produced during a simulation run. */
/**
 * Each round-history entry is intended to hold the simulation results for one round.
 * @type {Array<Object>}
 */
var roundHistory = [];
/** @type {Array<Object>} Records of boss-related checkpoints and progression results. */
/**
 * Stores checkpoint information associated with boss preparation and boss rounds.
 * @type {Array<Object>}
 */
var bossMilestones = [];
// --- MK traker ---
/**
 * @type {Object<string, boolean>}
 * Enable/disable flags for the Monkey Knowledge bonuses modeled by the optimizer.
 * Each property corresponds to one supported Monkey Knowledge effect.
 */
var MK_FLAGS = {
    moreCash: false,
    betterDeals: false,
    flatPack: false,
    bankDeposits: false,
    biggerBanks: false,
    insiderTrades: false,
    bling: false,
    veteranMonkeyTraining: false,
    empoweredHeroes: false
}
// ==================== 3. ENTRY POINT & TEST RUNNER ====================
/**
• Main entry point: builds the tower catalog, resets board memory,
• and runs verification tests for wave data, range packing, and weight charts.
*/
/**
 * Build the tower catalog, initialize the simulation state, and run diagnostic checks for catalog data, range calculations, and action weights.
 * @returns {void} 
 */
function start() {
    // 1. Build all 539 legal tower crosspaths (e.g. 1-1-0 farm, 2-0-3 farm, 0-4-0 & 0-4-1 druid)
    TOWER_CATALOG = buildFullTowerCatalog();
    resetBoardMemory(); console.log("Catalog Built: " + Object.keys(TOWER_CATALOG).length + " total crosspaths.");
    console.log("Check 1-1-0 Farm:", TOWER_CATALOG["farm_110"].name + " | Income: $" + TOWER_CATALOG["farm_110"].baseIncome);
    console.log("Check 2-0-3 Farm:", TOWER_CATALOG["farm_203"].name + " | Income: $" + TOWER_CATALOG["farm_203"].baseIncome);
    console.log("Check 0-4-0 Druid:", TOWER_CATALOG["druid_040"].name + " | Range: " + TOWER_CATALOG["druid_040"].baseRange);
    console.log("Check 0-4-1 Druid:", TOWER_CATALOG["druid_041"].name + " | Range: " + TOWER_CATALOG["druid_041"].baseRange);// 2. Test Range Stacking & Circle Packing
    boardMemory.hero.placed = true;
    boardMemory.hero.level = 5;
    boardMemory.towers["sky_400"] = 2;    // 2x Top Path Mermonkey (+24% range)
    boardMemory.towers["village_104"] = 1; // 1x Bigger Radius Village (+10% range)
    boardMemory.towers["alch_500"] = 1;    // 1x Permanent Brew (+15% range)
    boardMemory.towers["super_420"] = 1;   // 1x Support Temple (+20% range)
    var buffedDruidRange = getEffectiveRange(45, 4, true, false);
    var farmsInRange = calcTowersInRange(buffedDruidRange, 900);
    console.log("\nBuffed 0-4-1 Druid Range: " + buffedDruidRange + " -> Fits " + farmsInRange + " Farms!");// 3. Test Weight Chart on Round 15 (Empty Map) vs Round 65 (90% Full Map)
    resetBoardMemory();
    boardMemory.hero.placed = true;
    boardMemory.hero.level = 5;
    boardMemory.towers["farm_200"] = 2;
    boardMemory.landUsed = 1800; console.log("\n=== TOP 5 WEIGHT CHART: ROUND 15 (EMPTY MAP) ===");
    printTopWeights(buildWeightChart(15), 5); boardMemory.landUsed = 51120; // Set map to 90% full
    console.log("\n=== TOP 5 WEIGHT CHART: ROUND 65 (90% FULL MAP) ===");
    printTopWeights(buildWeightChart(65), 5);
}
/**
• Helper function to print the top N rows of a weight chart cleanly.
*/
/**
 * Print the highest-ranked entries from a generated action-weight chart.
 *
 * @param {Array<Object>} chart - Sorted or unsorted action-weight entries to display.
 * @param {number} limit - Maximum number of entries to print.
 * @returns {void} 
 */
function printTopWeights(chart, limit) {
    for (var i = 0; i < Math.min(limit, chart.length); i++) {
        var row = chart[i];
        console.log((i + 1) + ". " + row.action +
            " | Cost: $" + row.cost +
            " | +$" + row.income + "/rnd" +
            " | Net Val: $" + row.netValue +
            " | alpha: " + row.alpha +
            " | Weight: " + row.weight);
    }
}
// ==================== 4. CATALOG BUILDER SUBFUNCTIONS ====================
/**
• Checks if a (top, mid, bot) upgrade combination is legal in BTD6.
• Rule: One path can go to 5, one crosspath can go to 2, and the third must be 0.
* notes: there is no safty check for the inputs, so if you put in a negative number or a number greater than 5 it will return true, but that is not a valid crosspath
*/
/**
 * Determine whether a top/middle/bottom upgrade combination follows the game's crosspath rules.
 *
 * @param {number} t - Top-path upgrade tier.
 * @param {number} m - Middle-path upgrade tier.
 * @param {number} b - Bottom-path upgrade tier.
 * @returns {boolean} Result of the operation.
 */
function isValidCrosspath(t, m, b) {
    if (t > 0 && m > 0 && b > 0) return false;
    var pathsAboveTwo = (t > 2 ? 1 : 0) + (m > 2 ? 1 : 0) + (b > 2 ? 1 : 0); //if path is grater than 2 then add 1 to the counter, if not then add 0 to the counter
    return pathsAboveTwo <= 1; //then returns a bool which depends on how many paths are above 2, if there is more than 1 then return false, if not then return true
}
/**
• Sums the base tower cost plus all purchased top, middle, and bottom upgrades.
*/
/**
 * Calculate the medium-difficulty base tower price plus the prices of all selected path upgrades.
 *
 * @param {Object} cfg - Base configuration containing base, top, mid, and bot costs.
 * @param {number} t - Top-path upgrade tier.
 * @param {number} m - Middle-path upgrade tier.
 * @param {number} b - Bottom-path upgrade tier.
 * @returns {number} Result of the operation.
 */
function sumPathCosts(cfg, t, m, b) {
    var total = cfg.base;
    for (var i = 0; i < t; i++) total += cfg.top[i];
    for (var j = 0; j < m; j++) total += cfg.mid[j];
    for (var k = 0; k < b; k++) total += cfg.bot[k];
    return total;
}
/**
• Caculates the: income, base range, and base sellback rate for a specific crosspath.
*/
/**
 * Calculate the income, range, and base sellback rate associated with a tower crosspath.
 *
 * @param {string} towerType - Display name of the tower class.
 * @param {number} t - Top-path upgrade tier.
 * @param {number} m - Middle-path upgrade tier.
 * @param {number} b - Bottom-path upgrade tier.
 * @param {number} baseRange - Unmodified range from the tower configuration.
 * @returns {Object} Result of the operation.
 */
function getCrosspathStats(towerType, t, m, b, baseRange) {
    var income = 0;
    var range = baseRange;
    var sellRate = BASE_SELL_RATE;
    if (towerType === "Banana Farm") {
        if (b >= 2) sellRate = SALVAGE_SELL_RATE; // Banana Salvage (+10% sellback)
        var valMult = (m >= 2) ? 1.30 : 1.0;      // Valuable Bananas + MK (+30%)if (t === 5) income = 6000 * valMult;
        if (t === 5) income = 6000 * valMult; // 5-0-0 Farm income is $6,000 + 30% if Valuable Bananas is purchased
        else if (t === 4) income = 1500 * valMult; // 4-0-0 Farm income is $1,500 + 30% if Valuable Bananas is purchased
        else if (t === 3) income = 320 * valMult; // 3-0-0 Farm income is $320 + 30% if Valuable Bananas is purchased
        else if (m === 5) income = 233 + (t * 58); // 0-5-0 Farm income is $233 + $58 per top path tier
        else if (m === 4) income = 233 + (t * 58); // 0-4-0 Farm income is $233 + $58 per top path tier
        else if (m === 3) income = 233 + (t * 58); // 0-3-0 Farm income is $233 + $58 per top path tier
        else if (b === 5) income = 4000 + ((1120 + t * 140) * valMult); // 0-0-5 Farm income is $4,000 + $1,120 + $140 per top path tier + 30% if Valuable Bananas is purchased
        else if (b === 4) income = (1120 + t * 140) * valMult; // 0-0-4 Farm income is $1,120 + $140 per top path tier + 30% if Valuable Bananas is purchased
        else if (b === 3) income = (320 + t * 40) * valMult; // 0-0-3 Farm income is $320 + $40 per top path tier + 30% if Valuable Bananas is purchased
        else {
            //no primary crosspath so we will caculate base inomce value
            var bunches = 4;
            if (t === 1) bunches = 6;
            else if (t === 2) bunches = 8;
            income = bunches * 20 * valMult;
        }
    } else if (towerType === "Druid Monkey") {
        if (b >= 1) range += 10;     // 0-4-1 Druid Reach
        if (m === 4) income = 120;
        if (m === 5) income = 1120;  // $120 + $1,000 Spirit of the Forest vines
    } else if (towerType === "Monkey Village") {
        if (t >= 1) range += 8;      // 1-x-x Bigger Radius
        if (b === 3) income = 197;
        if (b === 4) income = 647;
        if (b === 5) income = 2400;
    } else if (towerType === "Monkey Buccaneer") {
        if (b >= 4) sellRate = 0.85;
        if (b >= 2) range += 11;
        if (b === 3) income = 220;
        else if (b === 4) income = 520;
        else if (b === 5) income = 800;
        if (m === 4) income += 838;
        if (m === 5) income += 2500;
    } else if (towerType === "Sniper Monkey") {
        if (m === 4) income = 1100;
        if (m === 5) income = 3000;
    } else if (towerType === "Heli Pilot") {
        if (m === 4) income = 1875;
        if (m === 5) income = 5625;
    } else if (towerType === "Engineer Monkey") {
        if (b === 4) income = 348;
        if (b === 5) income = 657;
    } else if (towerType === "Alchemist Monkey") {
        if (b === 3) income = 36;
        if (b === 4) income = 397;
    } else if (towerType === "Desperado") {
        if (m >= 4) income = 361;
    } else if (towerType === "Super Monkey") {
        if (m >= 1) range += 15;
        if (m >= 2) range += 17;
        if (t === 4) income = 5000;
        if (t === 5) income = 15000;
    } else if (towerType === "Skywarden") {
        if (t >= 2) range += 10; //just a place holder as we aslo need to add logic here or in its own function to caculate the range buff it gives
    } 
    //returns an object with the income, range, and sellRate for the given towerType and crosspath
    return {
         income: Math.round(income * 100) / 100, // Round to 2 decimal places
         range: range, 
         sellRate: sellRate 
    }; 
}
/**
• Loops through every monkey class and builds all 49 legal crosspath objects.
*/
/**
 * Generate catalog entries for every legal crosspath in TOWER_BASE_COSTS.
 * @returns {Object} Result of the operation.
 */
function buildFullTowerCatalog() {
    var catalog = {};
    for (var towerType in TOWER_BASE_COSTS) {
        var cfg = TOWER_BASE_COSTS[towerType];
        for (var t = 0; t <= 5; t++) {
            for (var m = 0; m <= 5; m++) {
                for (var b = 0; b <= 5; b++) {
                    if (!isValidCrosspath(t, m, b)) continue; 
                    var id = cfg.prefix + "_" + t + m + b;
                    var maxTier = Math.max(t, m, b);
                    var stats = getCrosspathStats(towerType, t, m, b, cfg.range); catalog[id] = {
                        id: id, //stores an id that you can use for searching up a tower and looks like this "sky_400" for a 4-0-0 skywarden
                        towerType: towerType, //store what tower it is
                        path: t + "-" + m + "-" + b, //stores the tower corspath like this "4-0-0"
                        name: t + "-" + m + "-" + b + " " + towerType, //stores the name and corsspath like this "4-0-0 Skywarden"
                        t: t, m: m, b: b, //srore the value of the each path and each tier
                        tier: maxTier, //store the highest tier of the tower
                        placement: cfg.placement, //store the placement of the tower like "land", "water", or "hybrid"
                        baseCost: sumPathCosts(cfg, t, m, b), //store the total cost of the tower and all of its upgrades
                        baseIncome: stats.income, //store the base income of the tower
                        space: cfg.space, //store the space of the tower
                        baseRange: stats.range, //store the base range of the tower
                        sellRate: stats.sellRate, //store the sell rate of the tower
                        isT5: (maxTier === 5) //store whether the tower is at tier 5
                    };
                }
            }
        }
    }
    return catalog;
}
// ==================== 5. WAVE & BLOON POPPING SUBFUNCTIONS ====================
/**
• Returns BTD6's freeplay cash scaling factor for round r.
*/
/**
 * Return the round-dependent multiplier applied to bloon-pop income.
 *
 * @param {number} r - Round number.
 * @returns {number} Result of the operation.
 */
function getCashScaling(r) {
    if (r <= 50) return 1.0;
    if (r <= 60) return 0.5;
    if (r <= 85) return 0.2;
    if (r <= 100) return 0.1;
    return 0.05;
}
/**
• Returns exact wave data (pop cash, end-of-round cash, duration, leads, MOAB RBE) for round r.
*/
/**
 * Build the income and wave-data record for a round using the active mode's RBE overrides.
 *
 * @param {number} r - Round number to retrieve.
 * @returns {Object} Result of the operation.
 */
function getRoundData(r) {
    var base = BASE_ROUNDS[r];
    var overrides = MODE_OVERRIDES[ROUND_MODE] || {};
    var rbe = (overrides[r] !== undefined) ? overrides[r] : base[0];
    var duration = base[1];
    var leads = base[2];
    var moabRbe = base[3]; var scale = getCashScaling(r);
    var popCash = rbe * scale;
    var eorCash = 100 + r;
    var nonMoabPopCash = Math.max(0, (rbe - moabRbe) * scale); return {
        round: r,
        rbe: rbe,
        scale: scale,
        popCash: popCash,
        eorCash: eorCash,
        totalBaseCash: popCash + eorCash,
        duration: duration,
        leads: leads,
        moabRbe: moabRbe,
        nonMoabPopCash: nonMoabPopCash
    };
}
// ==================== 6. BOARD MEMORY & RANGE SUBFUNCTIONS ====================
/**
• Resets boardMemory back to Round 1 starting values.
*/
/**
 * Restore the simulation's board state, starting cash, tower counts, hero state, and bank values.
 * @returns {void} 
 */
function resetBoardMemory() {
    boardMemory.cash = (STARTING_CASH + (MK_FLAGS.moreCash ? 200 : 0))/COOP_PLAYERS;
    boardMemory.landUsed = 0;
    boardMemory.waterUsed = 0;
    boardMemory.towers = {};
    boardMemory.protectedDefense = {}; 
    for (var id in TOWER_CATALOG) {
        boardMemory.towers[id] = 0;
        boardMemory.protectedDefense[id] = 0;
    } boardMemory.hero = { id: HERO_CHOICE, placed: false, level: 3, xp: 1000 };
    boardMemory.bankBalance = 0;
    boardMemory.imfDebt = 0;
    boardMemory.opolisSacrificedValue = 0;
}
/**
• Returns remaining free space units for "land", "water", or "hybrid" towers.
*/
/**
 * Return the remaining placement capacity for the requested placement category.
 *
 * @param {string} placement - Tower placement category: land, water, or hybrid.
 * @returns {number} Result of the operation.
 */
function getFreeSpace(placement) {
    var freeLand = MAX_LAND_SPACE - boardMemory.landUsed;
    var freeWater = MAX_WATER_SPACE - boardMemory.waterUsed;
    if (placement === "land") return freeLand;
    if (placement === "water") return freeWater;
    return freeLand + freeWater;
}
/**
• Counts how many towers of a given monkey class (e.g., "Banana Farm") are currently placed. 
*/
/**
 * Count all currently placed towers belonging to a specified tower class.
 *
 * @param {string} towerType - Tower class to count.
 * @returns {number} Result of the operation.
 */
function getTowerTypeCount(towerType) {
    var total = 0;
    for (var id in boardMemory.towers) {
        if (TOWER_CATALOG[id].towerType === towerType) {
            total += boardMemory.towers[id];
        }
    }
    return total;
}
/**
• Checks if any Tier 5 of a given tower class already exists on the board. (note to self be more specific with the tier 5 not just tower and tier 5 but what path too)
*/
/**
 * Check whether the board already contains a Tier 5 tower of the requested class.
 *
 * @param {string} towerType - Tower class to inspect.
 * @param {number} pathIndex - Optional path selector retained by the current function signature.
 * @returns {boolean} Result of the operation.
 */
function hasTier5OfClass(towerType, pathIndex) {
    for (var id in boardMemory.towers) {
        if (boardMemory.towers[id] > 0) {
            var spec = TOWER_CATALOG[id];
            if (spec.towerType === towerType && spec.isT5) return true;
        }
    }
    return false;
}
/**
• Checks if a tower has at least 1 unprotected copy that can be sold.
*/
/**
 * Check whether at least one unprotected copy of a tower can be sold automatically.
 *
 * @param {string} towerId - Catalog ID of the tower crosspath.
 * @returns {boolean} Result of the operation.
 */
function canSellTower(towerId) {
    var owned = boardMemory.towers[towerId] || 0;
    var locked = boardMemory.protectedDefense[towerId] || 0;
    return (owned - locked) >= 1;
}
/**
• Finds all legal 1-tier upgrades from towers currently placed on the board.
*/
/**
 * Collect every legal one-tier upgrade available for towers currently on the board.
 * @returns {Array<Object>} Result of the operation.
 */
function getLegalUpgrades() {
    var upgrades = [];
    for (var fromId in boardMemory.towers) {
        if (boardMemory.towers[fromId] <= 0) continue;
        var cur = TOWER_CATALOG[fromId];
        if (TOWER_BANS[cur.towerType]) continue; 
        var prefix = cur.id.split("_")[0]; //spits id into ["farm", "110"] and takes the first part which is the prefix for the tower type
        // Generate the 3 possible 1-tier upgrades (top, mid, bot)
        var nextIds = [
            prefix + "" + (cur.t + 1) + cur.m + cur.b,
            prefix + "" + cur.t + (cur.m + 1) + cur.b,
            prefix + "" + cur.t + cur.m + (cur.b + 1)
        ];
        // loops through the id and pairs it with the upgrades (id only stores leageal upgrades due to an early function called isValidCrosspath)
        for (var i = 0; i < nextIds.length; i++) {
            var next = TOWER_CATALOG[nextIds[i]];
            if (!next) continue;
            if (next.isT5 && hasTier5OfClass(next.towerType)) continue; // Skip if a Tier 5 of this class already exists
            upgrades.push({
                fromId: fromId,
                toId: next.id,
                upgradeCost: next.baseCost - cur.baseCost,
                dIncome: next.baseIncome - cur.baseIncome
            });
        }
    }
    return upgrades;
}
/**
• Counts eligible Top-Path Skywarden range stacks (max 3) for a target tower tier.
• Rule: Skywarden must be top path Tier 1+ and target tower must be the same tier or 1 tier below.
*/
/**
 * Count eligible top-path Skywarden stacks for a target tower tier, up to the configured maximum.
 *
 * @param {number} targetTier - Tier of the tower receiving the range bonus.
 * @returns {number} Result of the operation.
 */
function getSkywardenRangeStacks(targetTier) {
    var stacks = 0;
    for (var id in boardMemory.towers) {
        var count = boardMemory.towers[id];
        if (count <= 0) continue;
        var spec = TOWER_CATALOG[id];
        if (spec.towerType === "Skywarden" && spec.t >= 1) {
            if (targetTier <= spec.t && targetTier >= spec.t + 1) {
                stacks += count;
            }
        }
    }
    return Math.min(RANGE_BUFFS.skywardenMaxStacks, stacks);
}
/**
• Calculates the final buffed range of a tower after applying all active range auras.
**Part 4 of 5:**

```javascript
/**
 * Calculate a tower's range after applying the range bonuses currently represented by the simulation.
 *
 * @param {number} baseRange - Tower's base range.
 * @param {number} targetTier - Tier of the tower receiving range bonuses.
 * @param {boolean} isDruid - Whether the target tower is a Druid.
 * @param {boolean} useDesperadoAbility - Whether to apply the Desperado Take Aim ability bonus.
 * @returns {number} Result of the operation.
 */
function getEffectiveRange(baseRange, targetTier, isDruid, useDesperadoAbility) {
    var mult = 1.0;
    var add = 0.0;

    // 1. Top-Path Mermonkey stacks
    add += getSkywardenRangeStacks(targetTier) * RANGE_BUFFS.skywardenPerStack;

    // 2. Village Bigger Radius (1-x-x+)
    for (var id in boardMemory.towers) {
        if (boardMemory.towers[id] > 0) {
            var mvs = TOWER_CATALOG[id]; //monkey village search
            if (mvs.towerType === "Monkey Village") {
                mult += RANGE_BUFFS.villageBiggerRadius;
                break;
            }
        }
    }

    // 3. Permanent Brew (5-x-x Alchemist)


    // 4. Support Temple (4-x-x) & True Sun God (5-x-x)
    for (var id in boardMemory.towers) {
        if (boardMemory.towers[id] > 0) {
            var TSGS = TOWER_CATALOG[id]; //TSG search
            if (TSGS.towerType === "Super Monkey" && TSGS.t >= 4 ) {
                mult += RANGE_BUFFS.supportTemple;
                if(TSGS.t === 5){
                    mult += RANGE_BUFFS.trueSunGod + RANGE_BUFFS.supportTemple;
                }
                break;
            }                   
        }
    }

    // 5. Middle-Path Desperado (Take Aim ability)
    var hasMidDesp = (boardMemory.towers["desp_040"] || 0) + (boardMemory.towers["desp_140"] || 0) + (boardMemory.towers["desp_240"] || 0) +
        (boardMemory.towers["desp_041"] || 0) + (boardMemory.towers["desp_042"] || 0) + (boardMemory.towers["desp_050"] || 0) > 0;
    if (useDesperadoAbility && hasMidDesp) mult += RANGE_BUFFS.desperadoTakeAim;

    // 6. Obyn Lv 5+ (+40% Druid range)
    if (isDruid && boardMemory.hero.id === "Obyn" && boardMemory.hero.placed && boardMemory.hero.level >= 5) {
        add += RANGE_BUFFS.obynDruidRange;
    }

    // 7. Return final effective range
    return Math.round(baseRange * mult) + add;
}
/**
• Estimates how many target towers (Farms or Druids) fit inside an effective radius.
* note i plan to replace this system with acordianite system to better and more acuratly caculate how many towers are in which range to see make decisons.
*/
/**
 * Estimate how many towers of a given footprint fit within a circular effective range.
 *
 * @param {number} effectiveRadius - Effective radius available for placement.
 * @param {number} targetFootprint - Footprint area used to select the estimated target radius.
 * @returns {number} Result of the operation.
 */
function calcTowersInRange(effectiveRadius, targetFootprint) {
    var targetRad = (targetFootprint >= 900) ? 15 : (targetFootprint >= 400 ? 10 : 4);
    return Math.floor(PACKING_EFFICIENCY * Math.pow(effectiveRadius / targetRad, 2)); //finds the area of pi * r^2 to find the area to see how many tower can fit into that range
}
// ==================== 7. WEIGHT & VALUATION SUBFUNCTIONS ====================
/**
• Returns remaining rounds until the next upcoming Boss Event target (39, 59, 79, 99, 119), so we can use this to caculate how many rounds we have left to make money before the next boss round.
*/
/**
 * Return the number of rounds remaining until the next configured boss-preparation milestone.
 *
 * @param {number} r - Current round.
 * @returns {number} Result of the operation.
 */
function getRemainingBossRounds(r) {
    for (var i = 0; i < BOSS_ROUNDS.length; i++) {
        if (r <= BOSS_ROUNDS[i]) return Math.max(1, BOSS_ROUNDS[i] - r);
    }

    //returns 1 if no valid answer to next boss round (itheir its currently a boss round or no boss rounds left)
    return 1;
}
/**
• Calculates Map Congestion Factor alpha = (SpaceUsed / TotalSpace)^k (0.00 to 1.00).
*/
/**
 * Calculate the map-congestion factor for the requested placement category.
 *
 * @param {string} placement - Placement category: land, water, or hybrid.
 * @returns {number} Result of the operation.
 */
function getCongestionAlpha(placement) {
    var landRatio = Math.min(1.0, boardMemory.landUsed / MAX_LAND_SPACE);
    var waterRatio = Math.min(1.0, boardMemory.waterUsed / MAX_WATER_SPACE); 

    //defualts to land ratio and replaces it with water ratio if the placement is water or hybrid
    var fillRatio = landRatio;
    if (placement === "water") { 
        fillRatio = waterRatio;
    }else if (placement === "hybrid"){
        fillRatio = Math.min(landRatio, waterRatio);
    } 

    //returns (space used / total space) ^ k, where k is the congestion exponent (default 2.0)
    return Math.pow(fillRatio, CONGESTION_EXPONENT);
}
/**
• Calculates final purchase/upgrade cost C_{i,r} after difficulty, MK, and active aura discounts.
*/
/**
 * Calculate a purchase or upgrade price after difficulty, Monkey Knowledge, and detected aura discounts.
 *
 * @param {number} baseCost - Undiscounted medium-difficulty price.
 * @param {string} towerType - Tower class being purchased or upgraded.
 * @returns {number} Result of the operation.
 */
function getEffectiveCost(baseCost, towerType) {
    var diffMult = DIFFICULTY_MULTIPLIERS[DIFFICULTY] || 1.0;
    var mkMult = (towerType === "Banana Farm" || towerType === "Monkey Village") ? FARM_VILLAGE_MK_DISCOUNT : 1.0; 
    var auraMult = 1.0;
    for (var id in boardMemory.towers) {
        if (boardMemory.towers[id] > 0) {
            var mvs = TOWER_CATALOG[id]; 
            if (mvs.towerType === "Monkey Village" && mvs.b >= 1 ) {
                auraMult *= 0.90;
                if(mvs.b >= 2){
                    auraMult *= 0.95;
                    villagePerstacks++;
                    if (villagePerstacks >= villageMaxStacks) {
                        break;
                    }
                }else{
                    break;
                }
            }
        }
    }
    for (var id in boardMemory.towers) {
        if (boardMemory.towers[id] > 0) {
            var TSGS = TOWER_CATALOG[id]; //TSG search
            if (TSGS.towerType === "Super Monkey" && TSGS.t >= 4 ) {
                auraMult *= 0.80;
                if(TSGS.t === 5){
                    auraMult *= 0.80;
                }
                break;
            }                   
        }
    }

    return Math.round(baseCost * diffMult * mkMult * auraMult);
}
/**
• Calculates live sellback rate S_{rate} including Favored Trades stacks (capped at 95%).
*/
/**
 * Calculate the current sellback rate after applying detected Favored Trades bonuses and the sellback cap.
 *
 * @param {number} baseSellRate - Base sellback rate for the tower.
 * @returns {number} Result of the operation.
 */
function getEffectiveSellRate(baseSellRate) {
    for (var id in boardMemory.towers) {
        if (boardMemory.towers[id] > 0) {
            var BS = TOWER_CATALOG[id]; //baot search
            if (BS.towerType === "boat" && BS.b >= 4 ) {
                favoredCount++;
                if (favoredCount >= maxFavoredCount) {
                    break;
                }
            }                   
        }
    }

    return Math.min(MAX_SELL_RATE, baseSellRate + (favoredCount * 0.04));
}
/**
• Subfunction 1: Calculates Discount-Adjusted Marginal Net Value V_{i,r} = (dIncome * R_rem) + (C * S_rate) - C.
* -adIncome = additional income per round from the tower or upgrade
* -cost = the cost of the tower or upgrade
* -sellRate = the effective sellback rate for the tower or upgrade
* -rRem = remaining rounds until the next boss event
*/
/**
 * Calculate the projected net cash value of a build or upgrade over the remaining rounds.
 *
 * @param {number} adIncome - Additional income generated per round.
 * @param {number} cost - Purchase or upgrade cost.
 * @param {number} sellRate - Expected sellback fraction.
 * @param {number} rRem - Number of rounds remaining for income generation.
 * @returns {number} Result of the operation.
 */
function calcMarginalNetValue(adIncome, cost, sellRate, rRem) {
    return (adIncome * rRem) + (cost * sellRate) - cost;
}
/**
• Subfunction 2: Calculates Unified Efficiency Score U combining Cash ROI and Space Yield via alpha.
* perpuse when map fills up the algorithem will start taking space into more consideration then acutal ROI
*/
/**
 * Combine cash return and map-space efficiency into a single score using the congestion factor.
 *
 * @param {number} averageYield - Average net yield per remaining round.
 * @param {number} cost - Action cost.
 * @param {number} dSpace - Additional map space consumed.
 * @param {number} alpha - Congestion factor between zero and one.
 * @returns {number} Result of the operation.
 */
function calcUnifiedScore(averageYield, cost, dSpace, alpha) {
    var cashROI = averageYield / Math.max(1, cost); // does somthing realy simalor to colcMarginalNetValue
    var spaceScore = (dSpace > 0) ? (averageYield / (dSpace * SHADOW_PRICE_PER_SPACE)) : (cashROI * 1.5); //if it takes up space then it does averageYield / (dSpace * SHADOW_PRICE_PER_SPACE) if it is upgrading instead and therofore not increaseing the amount space used it gets a 1.5X bonuse 
    return ((1 - alpha) * cashROI) + (alpha * spaceScore); //returns the alpha score (alpha is used for caulating space effcencie (curently set to $25 for each space unite))
}
/**
• Master Weight Evaluator: Combines V_{i,r}, alpha, and U for any build, upgrade, or sell action.
* params - sn onject of the tower we are curetly looking at
*/
/**
 * Evaluate a build, upgrade, or sell action and return its net value, congestion factor, and ranking weight.
 *
 * @param {Object} params - Action details including actionType, cost, dIncome, dSpace, placement, and sellRate.
 * @param {number} r - Current round.
 * @returns {Object} Result of the operation.
 */
function evaluateActionWeight(params, r) {
    var RRTB = getRemainingBossRounds(r); //remainging rounds till boss
    var alpha = getCongestionAlpha(params.placement); 
    if (params.actionType === "SELL") {
        var cashRecovered = Math.abs(params.cost);
        var spaceCredit = Math.abs(params.dSpace) * SHADOW_PRICE_PER_SPACE * alpha;
        var sellNetVal = cashRecovered + spaceCredit - (params.dIncome * RRTB);
        if (sellNetVal <= 0){
            return { netValue: sellNetVal, alpha: alpha, unifiedWeight: -1 };
        }else{
            return {
                netValue: Math.round(sellNetVal),
                alpha: Math.round(alpha * 1000) / 1000,
                unifiedWeight: Math.round((sellNetVal / Math.max(1, cashRecovered)) * 10000) / 10000
            };
        }
    }
    var netValue = calcMarginalNetValue(params.dIncome, params.cost, params.sellRate, RRTB);
    if (netValue <= 0) {
        return { netValue: Math.round(netValue), alpha: Math.round(alpha * 1000) / 1000, unifiedWeight: 0 };
    } var avergeIncomePerRound = netValue / RRTB;
    var uScore = calcUnifiedScore(avergeIncomePerRound, params.cost, params.dSpace, alpha); 
    return {
        netValue: Math.round(netValue),
        alpha: Math.round(alpha * 1000) / 1000,
        unifiedWeight: Math.round(uScore * 10000) / 10000
    };
}
/**
• Builds and sorts a complete Weight Chart of sample builds and legal upgrades for round r.
* note druids need a complete rework once i set up the cordinate system were also checks for things like farms tier upgrade
*/
/**
 * Build and sort candidate tower purchases and legal upgrades by their calculated action weight.
 *
 * @param {number} r - Round at which candidate actions are evaluated.
 * @returns {Array<Object>} Result of the operation.
 */
/**
 * Each returned chart row contains action, cost, income, space, alpha,
 * netValue, and weight. Rows are sorted from highest weight to lowest.
 */
function buildWeightChart(r) {
    var chart = [];
    var sampleIds = [
        "farm_200", "farm_202", "farm_023", "farm_230", "farm_420",
        "druid_040", "druid_041", "boat_003", "boat_004", "sniper_040", "super_420"
    ]; 
    for (var i = 0; i < sampleIds.length; i++) {
        var spec = TOWER_CATALOG[sampleIds[i]];
        if (!spec || TOWER_BANS[spec.towerType]) continue; 
        var effCost = getEffectiveCost(spec.baseCost, spec.towerType);
        var effSell = getEffectiveSellRate(spec.sellRate);
        var totalIncome = spec.baseIncome; // Add dynamic range-packed Druid synergy if evaluating a Druid
        if (spec.towerType === "Druid Monkey" && spec.m >= 4) {
            var totFarms = getTowerTypeCount("Banana Farm");
            var effRad = getEffectiveRange(spec.baseRange, spec.tier, true, false);
            var maxFarms = Math.min(24, calcTowersInRange(effRad, 900));
            var obynMult = (boardMemory.hero.id === "Obyn" && boardMemory.hero.placed && boardMemory.hero.level >= 5) ? 1.5 : 1.0;
            totalIncome = (spec.baseIncome + Math.min(totFarms, maxFarms) * 80) * obynMult;
        }
        //in charge of seeing if it worth it to buy
        var res = evaluateActionWeight({actionType: "BUILD", cost: effCost, dIncome: totalIncome, dSpace: spec.space, placement: spec.placement, sellRate: effSell}, r);
        //charts will store our historical data 
        chart.push({
            action: "Build " + spec.name,
            cost: effCost,
            income: Math.round(totalIncome),
            space: spec.space,
            alpha: res.alpha,
            netValue: res.netValue,
            weight: res.unifiedWeight
        });
    }
    // in charge of seeing if its worth it to upgrade
    var upgrades = getLegalUpgrades();
    for (var u = 0; u < upgrades.length; u++) {
        var upg = upgrades[u];
        var toSpec = TOWER_CATALOG[upg.toId];
        var upgCost = getEffectiveCost(upg.upgradeCost, toSpec.towerType);
        var upgSell = getEffectiveSellRate(toSpec.sellRate); 
        var upgRes = evaluateActionWeight({actionType: "UPGRADE", cost: upgCost, dIncome: upg.dIncome, dSpace: 0, placement: toSpec.placement, sellRate: upgSell}, r); 
        //charts will store our historical data
        chart.push({
            action: "Upgrade " + TOWER_CATALOG[upg.fromId].path + " -> " + toSpec.name,
            cost: upgCost,
            income: Math.round(upg.dIncome),
            space: 0,
            alpha: upgRes.alpha,
            netValue: upgRes.netValue,
            weight: upgRes.unifiedWeight
        });
    }
    //sort all options from highest wieght to lowest weight
    chart.sort(function (a, b) { return b.weight - a.weight; });
    return chart;
}

// ==================== 7. MONKEY knowledge =====================================

/**
 * Placeholder for applying special-case Monkey Knowledge behavior to the simulation state.
 *
 * @param {string} mk - Monkey Knowledge identifier or modifier key.
 * @returns {void} 
 */
function check_mk_modifier(mk){
    if(MK_FLAGS.mk){
        if(MK_FLAGS.mk == MK_FLAGS.flatPack && boardMemory.towers === tower(id)){ //this function is just a place holder it will check for mk that only works for first towered placed (just testing logic)
            MK_FLAGS.flatPack = false;
        }
    }
}

//------------------------------- helper functions ------------------------------

//note still need to work on the logic of this function but im planning to use it to replace all the looping throught towers in memory are increase the specific perpourse then return that
/**
 * Count placed towers matching a class and minimum tier on a selected path, stopping at the requested stack limit.
 *
 * @param {string} towerType - Tower class to match.
 * @param {string} path - Path property to inspect, or any to use the highest tier.
 * @param {number} minTier - Minimum tier required on the selected path.
 * @param {number} maxStacks - Maximum count to return.
 * @returns {number} Result of the operation.
 */
function countMatchingTowers(towerType, path, minTier, maxStacks) {
    var total = 0;
    for (var id in boardMemory.towers) {
        var count = boardMemory.towers[id];
        if (count <= 0) continue;

        var spec = TOWER_CATALOG[id];
        if (spec.towerType !== towerType) continue;

        var tierVal = (path === "any") ? spec.tier : spec[path];
        if (tierVal >= minTier) {
            total += count;
            if (total >= maxStacks) {
                return maxStacks;
            }
        }
    }
    return total;
}

// start the optimizer and run tests
start();
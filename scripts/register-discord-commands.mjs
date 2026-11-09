const {
  DISCORD_APPLICATION_ID,
  DISCORD_BOT_TOKEN,
  DISCORD_GUILD_ID,
} = process.env;

if (!DISCORD_APPLICATION_ID || !DISCORD_BOT_TOKEN) {
  console.error(
    "Missing DISCORD_APPLICATION_ID or DISCORD_BOT_TOKEN. Load them from .env.local or your shell before running this script."
  );
  process.exit(1);
}

const commands = [
  {
    name: "price",
    description: "Look up WynnMarket pricing for an item",
    type: 1,
    options: [
      {
        name: "item",
        description: "Item name, optionally with tier roman numeral",
        type: 3,
        required: true,
        max_length: 100,
      },
    ],
  },
  {
    name: "predict",
    description: "Predict an item's price from known stat roll percentages",
    type: 1,
    options: [
      {
        name: "item",
        description: "Item name, optionally with tier roman numeral",
        type: 3,
        required: true,
        max_length: 100,
      },
      {
        name: "stats",
        description: "Comma-separated API stat rolls, like spellDamage=92,mainAttackDamage=80",
        type: 3,
        required: true,
        max_length: 1000,
      },
      {
        name: "rerolls",
        description: "Reroll count on the item",
        type: 4,
        required: false,
        min_value: 0,
        max_value: 30,
      },
      {
        name: "shiny",
        description: "Whether the item has a shiny stat",
        type: 5,
        required: false,
      },
    ],
  },
  {
    name: "silverbull",
    description: "Show Silverbull Share prices, or manage them as an admin",
    type: 1,
    options: [
      {
        name: "set",
        description: "Set the active Silverbull Share price in emeralds",
        type: 1,
        options: [
          {
            name: "price",
            description: "Emeralds per Silverbull Share",
            type: 10,
            required: true,
            min_value: 1,
          },
          {
            name: "notes",
            description: "Optional note or source",
            type: 3,
            required: false,
            max_length: 200,
          },
        ],
      },
      {
        name: "current",
        description: "Show the current Silverbull Share price",
        type: 1,
      },
      {
        name: "history",
        description: "Show recent Silverbull Share price updates",
        type: 1,
        options: [
          {
            name: "limit",
            description: "Number of recent updates to show",
            type: 4,
            required: false,
            min_value: 1,
            max_value: 10,
          },
        ],
      },
    ],
  },
];

const route = DISCORD_GUILD_ID
  ? `applications/${DISCORD_APPLICATION_ID}/guilds/${DISCORD_GUILD_ID}/commands`
  : `applications/${DISCORD_APPLICATION_ID}/commands`;

const response = await fetch(`https://discord.com/api/v10/${route}`, {
  method: "PUT",
  headers: {
    Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(commands),
});

const body = await response.text();

if (!response.ok) {
  console.error(`Discord command registration failed (${response.status}):`);
  console.error(body);
  process.exit(1);
}

console.log(
  `Registered ${commands.length} Discord command group${DISCORD_GUILD_ID ? " for guild commands" : " globally"}.`
);

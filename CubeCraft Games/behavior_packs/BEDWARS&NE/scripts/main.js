// Recorded by bedrocktool: the server's menus and scoreboards, rebuilt.
// Menus that weren't opened by an item or an entity can be opened with
//   /scriptevent bedrocktool:form <key>

import { world, system, DisplaySlotId, ObjectiveSortOrder } from "@minecraft/server";
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";

const FORMS = {};

const IMAGES = {};

const NEXT = {};

const ITEM_TRIGGERS = {};

const ENTITY_TRIGGERS = {};

const SCOREBOARDS = {
  "": [
    {
      "name": "sidebar",
      "displayName": "§f§l顶尖玩家",
      "slots": {
        "sidebar": 1
      },
      "scores": {}
    }
  ]
};

function text(t) {
  if (t === undefined || t === null) return "";
  if (typeof t === "string") return t;
  return { rawtext: Array.isArray(t.rawtext) ? t.rawtext : [{ text: JSON.stringify(t) }] };
}

function build(f) {
  switch (f.type) {
    case "form": {
      const form = new ActionFormData().title(text(f.title)).body(text(f.content));
      // Newer forms (Hive's cosmetics, lockers...) list their buttons with
      // headers, labels and dividers in "elements" instead of "buttons".
      const elements = f.elements ?? f.buttons ?? [];
      for (const e of elements) {
        switch (e.type ?? "button") {
          case "button": {
            const icon = !e.image ? undefined : e.image.type === "path" ? e.image.data : IMAGES[e.image.data];
            form.button(text(e.text), icon);
            break;
          }
          // only in newer @minecraft/server-ui versions
          case "header":
            if (typeof form.header === "function") form.header(text(e.text));
            break;
          case "label":
            if (typeof form.label === "function") form.label(text(e.text));
            break;
          case "divider":
            if (typeof form.divider === "function") form.divider();
            break;
        }
      }
      return form;
    }
    case "modal":
      return new MessageFormData()
        .title(text(f.title))
        .body(text(f.content))
        .button1(text(f.button1))
        .button2(text(f.button2));
    case "custom_form": {
      const form = new ModalFormData().title(text(f.title));
      let pending = "";
      for (const e of f.content ?? []) {
        const label = pending + (typeof e.text === "string" ? e.text : "");
        pending = "";
        switch (e.type) {
          case "label":
            pending = label + "\n";
            break;
          case "input":
            form.textField(label, e.placeholder ?? "", e.default ?? "");
            break;
          case "toggle":
            form.toggle(label, !!e.default);
            break;
          case "slider":
            form.slider(label, e.min ?? 0, e.max ?? 100, e.step ?? 1, e.default ?? e.min ?? 0);
            break;
          case "dropdown":
            form.dropdown(label, (e.options ?? []).map(text), e.default ?? 0);
            break;
          case "step_slider":
            form.dropdown(label, (e.steps ?? []).map(text), e.default ?? 0);
            break;
        }
      }
      return form;
    }
  }
  return undefined;
}

function showForm(player, key) {
  const f = FORMS[key];
  if (!f) return;
  const form = build(f);
  if (!form) return;
  form.show(player).then((r) => {
    if (r.canceled) return;
    const sel = f.type === "custom_form" ? "submit" : String(r.selection);
    const next = NEXT[key] && NEXT[key][sel];
    if (next) system.run(() => showForm(player, next));
  }).catch(() => {});
}

world.afterEvents.itemUse.subscribe((ev) => {
  const key = ITEM_TRIGGERS[ev.itemStack.typeId];
  if (key) system.run(() => showForm(ev.source, key));
});

function entityForm(player, t) {
  const key = ENTITY_TRIGGERS[t.typeId + "|" + (t.nameTag ?? "")] ?? ENTITY_TRIGGERS[t.typeId + "|"];
  if (key) system.run(() => showForm(player, key));
}

world.afterEvents.playerInteractWithEntity.subscribe((ev) => entityForm(ev.player, ev.target));

// Hive's NPCs open their menus when hit, too.
world.afterEvents.entityHitEntity.subscribe((ev) => {
  if (ev.damagingEntity?.typeId === "minecraft:player") entityForm(ev.damagingEntity, ev.hitEntity);
});

system.afterEvents.scriptEventReceive.subscribe((ev) => {
  if (ev.id !== "bedrocktool:form") return;
  const player = ev.sourceEntity ?? world.getAllPlayers()[0];
  if (player) system.run(() => showForm(player, ev.message.trim()));
});

const SLOTS = { sidebar: DisplaySlotId.Sidebar, list: DisplaySlotId.List, belowname: DisplaySlotId.BelowName };

// SCOREBOARDS has each saved world's scoreboard by its dimension: "" is
// the main world's (overworld, nether, end), merged worlds have their own.
// Scoreboards are the whole world's, so the one shown follows the player.
const RECORDED = new Set(Object.values(SCOREBOARDS).flat().map((o) => o.name));

function showScoreboard(dimensionId) {
  const board = SCOREBOARDS[dimensionId] ?? (dimensionId.startsWith("minecraft:") ? SCOREBOARDS[""] : undefined) ?? [];
  for (const id of Object.values(SLOTS)) {
    try { world.scoreboard.clearObjectiveAtDisplaySlot(id); } catch (e) {}
  }
  // the recorded objectives are rebuilt, so another world's don't linger
  for (const name of RECORDED) {
    const obj = world.scoreboard.getObjective(name);
    if (obj) {
      try { world.scoreboard.removeObjective(obj); } catch (e) {}
    }
  }
  for (const o of board) {
    let obj;
    try {
      obj = world.scoreboard.addObjective(o.name, o.displayName);
    } catch (e) {
      continue;
    }
    for (const [name, score] of Object.entries(o.scores)) {
      try { obj.setScore(name, score); } catch (e) {}
    }
    for (const [slot, order] of Object.entries(o.slots)) {
      const id = SLOTS[slot];
      if (!id) continue;
      try {
        world.scoreboard.setObjectiveAtDisplaySlot(id, {
          objective: obj,
          sortOrder: order === 1 ? ObjectiveSortOrder.Descending : ObjectiveSortOrder.Ascending,
        });
      } catch (e) {}
    }
  }
}

world.afterEvents.playerSpawn.subscribe((ev) => {
  if (ev.initialSpawn) system.run(() => showScoreboard(ev.player.dimension.id));
});

world.afterEvents.playerDimensionChange.subscribe((ev) => {
  system.run(() => showScoreboard(ev.toDimension.id));
});

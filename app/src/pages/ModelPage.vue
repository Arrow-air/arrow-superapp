<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import CadModel, { type Layer, type Thumbs } from '../modules/model/CadModel.vue';
import PartsNav, { type Sel } from '../modules/model/PartsNav.vue';
import ThreadRows from '../modules/threads/ThreadRows.vue';
import NewThread from '../modules/threads/NewThread.vue';
import type { ThreadType } from '../modules/threads/data';
import { isOpen, openVersion, startThread, state, threadsOnPart } from '../modules/threads/store';
import { useFreeze } from '../frame/freeze';
import { zoneIcon, zoneLabel, zonePath } from '../frame/nav';
import { useWorkspace } from '../frame/useWorkspace';
import { modelFor } from '../projects/models';

// Click a part of the project's assembly (Quiver's Dev Kit, Longshot's pack),
// see what's being discussed about it, and start a thread about it for the
// next version. Gavin's CAD explorer layout from app-frame: the model with an
// inspector that drills down from the areas a change would be discussed in,
// to an area's parts, to one part, with a call to action pinned to its foot.
// The part is the anchor: the thread lands in that part's zone. The selection
// lives in the URL (?zone=…&part=…).
const route = useRoute();
const router = useRouter();
const { project } = useWorkspace();
const m = computed(() => modelFor(project.value?.id));
const NEXT = computed(() => m.value.version);
const zoneForPart = (id: string) => m.value.zoneForPart(id);
const viewer = ref<InstanceType<typeof CadModel>>();

const selected = computed(() => (route.query.part as string | undefined) ?? null);
const sel = computed<Sel>(() => {
  const part = selected.value ?? undefined;
  return { zone: part ? zoneForPart(part) : (route.query.zone as string | undefined), part };
});
function pick(s: Sel | null) {
  const { part: _p, zone: _z, ...rest } = route.query;
  const query: Record<string, any> = { ...rest };
  if (s?.part) query.part = s.part;
  else if (s?.zone) query.zone = s.zone;
  router.replace({ query });
}
const select = (id: string | null) => pick(id ? { part: id } : sel.value.zone && !sel.value.part ? { zone: sel.value.zone } : null);

const inModel = ref<string[]>([]);
const layers = ref<Layer[]>([]);
const explode = ref(0);
const thumbs = reactive<Thumbs>({});
const labels = computed(() => m.value.labels);
const partName = (id: string) => m.value.partName(id) ?? labels.value[id] ?? id;

// The areas, in the order of the next-version page, with the parts of each in the model.
const zones = computed(() => {
  const byZone = new Map<string, string[]>();
  for (const id of inModel.value) byZone.set(zoneForPart(id), [...(byZone.get(zoneForPart(id)) ?? []), id]);
  const order = [...m.value.zoneOrder, ...[...byZone.keys()].filter((z) => !m.value.zoneOrder.includes(z))];
  return order.filter((z) => byZone.has(z)).map((z) => ({ id: z, label: zoneLabel(z), parts: byZone.get(z)!.sort() }));
});
function onReady(ids: string[], l: Layer[]) {
  inModel.value = ids;
  layers.value = l;
  viewer.value?.thumbnails([
    ...zones.value.map((z) => ({ key: `zone:${z.id}`, parts: z.parts })),
    ...zones.value.flatMap((z) => z.parts.map((id) => ({ key: id, parts: [id] }))),
  ], (key, url) => (thumbs[key] = url));
}

const openOn = (id: string) => state.threads.filter((t) => t.part === id && isOpen(t)).length;
const openCount = (ids: string[]) => ids.reduce((n, id) => n + openOn(id), 0);
const discussed = computed(() => inModel.value.filter((id) => openOn(id) > 0));
// An area lights its parts and ghosts the rest; the whole aircraft lights everything.
const lit = computed(() => (sel.value.zone ? zones.value.find((z) => z.id === sel.value.zone)?.parts ?? null : null));
const anchored = computed(() => state.threads.filter((t) => t.part && inModel.value.includes(t.part)));
const zoneThreads = computed(() => anchored.value.filter((t) => lit.value?.includes(t.part!)));
const partThreads = computed(() => (selected.value ? threadsOnPart(selected.value) : []));
const facts = computed(() => (selected.value ? m.value.facts(selected.value) : {}));

// Layer switches (the whole aircraft).
const hidden = ref<string[]>([]);
const toggle = (id: string) => (hidden.value = hidden.value.includes(id) ? hidden.value.filter((h) => h !== id) : [...hidden.value, id]);
const solo = (id: string) => (hidden.value = layers.value.map((l) => l.id).filter((l) => l !== id));

// Starting a thread about the selected part or area, in place of the level below the path.
const freeze = useFreeze();
const composing = ref(false);
const about = ref<'part' | 'zone'>('part');
watch(() => [sel.value.zone, sel.value.part], () => { composing.value = false; about.value = sel.value.part ? 'part' : 'zone'; });
const subject = computed(() => (sel.value.part ? partName(sel.value.part) : sel.value.zone ? zoneLabel(sel.value.zone) : ''));
async function post(d: { type: ThreadType; title: string; body: string; key: string }): Promise<boolean> {
  if (!sel.value.zone) return false;
  const t = await startThread({ zone: sel.value.zone, part: about.value === 'part' ? sel.value.part : undefined, title: d.title, body: d.body, type: d.type, version: NEXT.value, key: d.key });
  if (!t) return false;
  composing.value = false;
  if (t) router.replace({ query: { ...route.query, thread: t.id } });
  return true;
}
</script>

<template>
  <div class="mp">
    <aside class="side" aria-label="Model">
      <NewThread
        v-if="composing && sel.zone"
        v-model:scope="about"
        class="nt"
        :where="zoneLabel(sel.zone)"
        :where-icon="zoneIcon(sel.zone)"
        :scopes="sel.part ? [{ key: 'part', label: partName(sel.part) }, { key: 'zone', label: zoneLabel(sel.zone) }] : undefined"
        type="proposal"
        :version="openVersion()"
        body-hint="Why: what it fixes, what it costs, what else it touches"
        :draft-key="`new:model:${sel.part ?? sel.zone}`"
        :submit="post"
        @cancel="composing = false"
      />
      <PartsNav v-else :label="m.title" :zones="zones" :thumbs="thumbs" :selection="sel" :part-name="partName" :open-count="openCount" @pick="pick">
        <template #root-head>
          <p class="kicker">{{ m.kicker }}</p>
          <h1 class="title">{{ m.title }}</h1>
          <p class="muted">{{ inModel.length }} parts. Pick an area or click a part to see its threads, or start one for {{ NEXT }}.</p>
        </template>
        <template #root>
          <div class="sh">
            <h2 class="sh-t">Layers</h2>
            <span class="sh-n">{{ layers.length - hidden.length }} of {{ layers.length }} shown</span>
            <button v-if="hidden.length" type="button" class="sh-a" @click="hidden = []">Show all</button>
          </div>
          <ul class="layers">
            <li v-for="l in layers" :key="l.id" class="layer" :class="{ off: hidden.includes(l.id) }">
              <button type="button" class="eye" role="switch" :aria-checked="!hidden.includes(l.id)" :aria-label="`Show ${l.label}`" :title="hidden.includes(l.id) ? 'Show' : 'Hide'" @click="toggle(l.id)">
                <svg v-if="!hidden.includes(l.id)" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" /><circle cx="8" cy="8" r="2" /></svg>
                <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2.5l11 11M6.4 4A6.6 6.6 0 0 1 8 3.5c4 0 6.5 4.5 6.5 4.5a11 11 0 0 1-1.9 2.4M10 11.9A6 6 0 0 1 8 12.5C4 12.5 1.5 8 1.5 8a11 11 0 0 1 2.3-2.8" /></svg>
              </button>
              <span class="lname">{{ l.label }}</span>
              <button type="button" class="solo" :title="`Show only ${l.label}`" @click="solo(l.id)">Solo</button>
              <span class="count">{{ l.parts.length }}</span>
            </li>
          </ul>

          <div class="sh">
            <h2 class="sh-t">Under discussion</h2>
            <span class="sh-n">{{ anchored.filter(isOpen).length }} open</span>
          </div>
          <div v-if="anchored.filter(isOpen).length" class="list"><ThreadRows :threads="anchored.filter(isOpen)" quiet /></div>
          <p v-else class="muted">No open threads are attached to parts yet.</p>
        </template>
        <template #zone>
          <div class="sh"><h2 class="sh-t">Threads about these parts</h2><span class="sh-n">{{ zoneThreads.length }}</span></div>
          <div v-if="zoneThreads.length" class="list"><ThreadRows :threads="zoneThreads" quiet /></div>
          <p v-else class="muted">None yet.</p>
          <RouterLink class="zlink" :to="zonePath(sel.zone!)">All of {{ zoneLabel(sel.zone!) }}'s discussion</RouterLink>
        </template>
        <template #part>
          <dl v-if="selected" class="facts">
            <template v-if="facts.qty"><dt>Qty</dt><dd>{{ facts.qty }}</dd></template>
            <template v-if="facts.material"><dt>Material</dt><dd>{{ facts.material }}</dd></template>
            <template v-if="facts.cost"><dt>Unit cost</dt><dd>{{ facts.cost }}</dd></template>
            <template v-if="facts.supplier"><dt>Supplier</dt><dd>{{ facts.supplier }}</dd></template>
            <template v-if="facts.makeBuy"><dt>Make or buy</dt><dd>{{ facts.makeBuy }}</dd></template>
            <template v-if="facts.note"><dt>Note</dt><dd>{{ facts.note }}</dd></template>
            <template v-if="facts.source"><dt>Source</dt><dd><a :href="facts.source.url" target="_blank" rel="noopener">{{ facts.source.label }}</a></dd></template>
            <dt>Discussed in</dt><dd><RouterLink :to="zonePath(zoneForPart(selected))">{{ zoneLabel(zoneForPart(selected)) }}</RouterLink></dd>
          </dl>
          <div class="sh"><h2 class="sh-t">Threads about this part</h2><span class="sh-n">{{ partThreads.length }}</span></div>
          <div v-if="partThreads.length" class="list"><ThreadRows :threads="partThreads" quiet /></div>
          <p v-else class="muted">None yet.</p>
        </template>
      </PartsNav>

      <!-- The call to action, pinned to the panel's foot; tiles scroll under it. -->
      <div v-if="sel.zone && !composing" class="cta-foot">
        <button type="button" class="cta" @click="composing = true">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3.5h10v7H7l-3 2.5v-2.5H3z" /></svg>
          <span>Start a{{ openVersion() === NEXT ? '' : ` ${openVersion()}` }} thread about <b>{{ subject }}</b></span>
        </button>
        <!-- The window this thread lands in, and how long it stays open. -->
        <p class="window" :data-level="freeze.level.value">
          <template v-if="!freeze.active.value">Opens for {{ NEXT }}</template>
          <template v-else-if="!freeze.frozen.value">Open for {{ NEXT }} until design freeze · <b>{{ freeze.label.value }}</b> left</template>
          <template v-else>{{ NEXT }} design frozen · discussion is open for {{ freeze.next }}</template>
        </p>
      </div>
      <p v-if="!sel.zone" class="src">
        {{ m.source.text }}
        <template v-for="l in m.source.links" :key="l.url"><a :href="l.url" target="_blank" rel="noopener">{{ l.label }}</a> · </template>
        <RouterLink :to="m.bomPath">Bill of materials</RouterLink>
      </p>
    </aside>

    <div class="stage">
      <CadModel
        ref="viewer"
        :look="m.look"
        :lit="lit"
        :hidden="hidden"
        :selected="selected"
        :discussed="discussed"
        :explode="explode"
        :labels="labels"
        @select="select"
        @ready="onReady"
      >
        <template #tools>
          <label class="explode">Explode <input v-model.number="explode" type="range" min="0" max="0.9" step="0.01" aria-label="Explode" :style="{ '--fill': `${(explode / 0.9) * 100}%` }" /></label>
          <button type="button" class="reset" @click="pick(null); viewer?.reset()">Reset view</button>
        </template>
      </CadModel>
    </div>
  </div>
</template>

<style scoped>
.mp { display: grid; grid-template-columns: 340px minmax(0, 1fr); height: 100%; min-height: 520px; }
.side {
  position: relative; display: flex; flex-direction: column; min-height: 0; overflow-y: auto; padding: 22px 20px 16px;
  border-right: 1px solid var(--slate-a4); background: var(--slot-bg); scrollbar-width: thin;
}
.stage { position: relative; min-height: 0; }
.stage > :deep(.viewer) { position: absolute; inset: 0; }
.kicker { margin: 0 0 4px; font-size: var(--text-sm); color: var(--fg-faint); }
.title { margin: 0 0 6px; font-size: var(--page-title); font-weight: 600; color: var(--fg); line-height: 1.3; }
.muted { margin: 0; font-size: var(--text-base); line-height: 1.5; color: var(--fg-muted); }

/* Section heads (STYLE.md): heading, a count, an action at the right. */
.sh, .side :deep(.head) { display: flex; align-items: baseline; gap: 10px; margin: 26px 0 8px; }
.sh-t { margin: 0; font-size: var(--text-nav); font-weight: 600; color: var(--fg); }
.sh-n { font-size: var(--text-sm); color: var(--fg-muted); }
.sh-a { margin-left: auto; padding: 0; border: 0; background: none; color: var(--accent-text); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.sh-a:hover { text-decoration: underline; }

/* Layers: a visibility switch per row, Solo on hover; hidden rows step back. */
.layers { margin: 0; padding: 0; list-style: none; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); overflow: hidden; }
.layer { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px 0 6px; }
.layer + .layer { border-top: 1px solid var(--slate-a3); }
.layer:hover { background: var(--slate-a2); }
.eye { display: grid; place-items: center; width: 26px; height: 26px; flex: none; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--fg-muted); cursor: pointer; }
.eye:hover { background: var(--slate-a3); color: var(--fg); }
.eye svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.lname { flex: 1; min-width: 0; color: var(--fg); font-size: var(--text-nav); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.layer.off .lname, .layer.off .count { color: var(--fg-faint); }
.layer.off .eye { color: var(--fg-faint); }
.count { width: 18px; text-align: right; font-size: var(--text-sm); color: var(--fg-muted); font-variant-numeric: tabular-nums; }
.solo { padding: 2px 6px; border: 0; border-radius: 5px; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-sm); cursor: pointer; opacity: 0; }
.layer:hover .solo, .solo:focus-visible { opacity: 1; }
.solo:hover { background: var(--slate-a3); color: var(--fg); }
.eye:focus-visible, .solo:focus-visible, .sh-a:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.list { border: 1px solid var(--slate-a4); border-radius: 12px; overflow: hidden; background: var(--slate-a2); }
.zlink { margin: 10px 0 0; font-size: var(--text-sm); color: var(--accent-text); text-decoration: none; }
.zlink:hover { text-decoration: underline; }

.facts { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 10px 0 0; padding: 12px 14px; border: 1px solid var(--slate-a4); border-radius: 10px; background: var(--slate-a2); font-size: var(--text-base); }
.facts dt { color: var(--fg-muted); }
.facts dd { margin: 0; color: var(--fg-2); }
.facts a { color: var(--accent-text); text-decoration: none; }
.facts a:hover { text-decoration: underline; }

/* Pinned to the panel's foot; tiles scroll under it behind a short fade. */
.cta-foot {
  position: sticky; bottom: -16px; flex: none; margin: auto -20px -16px; padding: 28px 20px 16px;
  background: linear-gradient(to bottom, transparent, var(--slot-bg) 40%);
}
.cta {
  display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 36px; padding: 0 12px;
  border: 0; border-radius: 9px; background: var(--indigo-9); color: #fff; font: inherit; font-size: var(--text-base); font-weight: 500; cursor: pointer;
  transition: background-color 120ms, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
}
.cta:hover { background: var(--indigo-10); }
.cta:active { transform: scale(0.98); }
.cta:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.cta span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cta b { font-weight: 600; }
.cta svg { flex: none; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
.window { margin: 8px 0 0; text-align: center; font-size: var(--text-sm); color: var(--fg-muted); font-variant-numeric: tabular-nums; }
.window b { font-weight: 600; color: var(--fg-2); }
.window[data-level='soon'] b { color: var(--amber-11); }
.window[data-level='urgent'] b, .window[data-level='frozen'] { color: var(--red-11); }
.src { margin: 26px 0 0; font-size: var(--text-sm); color: var(--fg-faint); line-height: 1.6; }
.src a { color: var(--fg-muted); }
.src a:hover { color: var(--fg); }

/* Viewer tools: the same quiet chips as the camera controls. */
.explode, .reset {
  display: inline-flex; align-items: center; gap: 10px; height: 28px; padding: 0 12px; border: 0; border-radius: 8px;
  background: var(--chip-bg); color: var(--fg-2); font: inherit; font-size: var(--text-sm); font-weight: 500;
}
.explode input {
  width: 96px; height: 4px; margin: 0; border-radius: 2px; appearance: none; cursor: pointer;
  background: linear-gradient(to right, var(--fg-muted) var(--fill, 0%), var(--slate-a5) var(--fill, 0%));
}
.explode input::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--fg); box-shadow: 0 1px 2px rgb(0 0 0 / 0.4); }
.explode input::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: var(--fg); }
.explode input:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.reset { margin-left: auto; cursor: pointer; transition: color 120ms, background-color 120ms; }
.reset:hover { color: var(--fg); background: var(--chip-hover); }
.reset:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
@media (max-width: 899px) {
  .mp { grid-template-columns: minmax(0, 1fr); grid-template-rows: 52vh auto; height: auto; }
  .stage { order: -1; height: 52vh; }
  .side { border-right: 0; border-top: 1px solid var(--slate-a3); }
}
</style>

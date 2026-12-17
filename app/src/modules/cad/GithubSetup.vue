<script setup lang="ts">
// "Use my GitHub account", one step at a time: connect GitHub, sign Arrow's CLA, create a fork,
// then install Arrow's app on that fork. Only the current step has a button. GitHub opens in a new
// tab; the step completes by itself when GitHub reports it (PublishChoice checks every few seconds
// and when this tab is back in front), or right away with "I'm done".
import { computed } from 'vue';
import pin from './cla/cla.json' with { type: 'json' };
import type { GithubPath } from './propose';

const props = defineProps<{ project: string; login: string | null; personal: GithubPath; busy: boolean; checking: boolean; waiting: string }>();
const emit = defineEmits<{ connect: []; check: []; opened: [step: string] }>();

const upstream = computed(() => 'Arrow-air/project-' + props.project);
const fork = computed(() => (props.login ?? '') + '/project-' + props.project);
const steps = computed(() => {
  const p = props.personal;
  return [
    { key: 'connect', title: 'Connect GitHub', done: !!props.login && p.state !== 'connect' },
    { key: 'cla', title: 'Sign Arrow’s contributor agreement (CLA)', done: p.cla === 'signed' },
    { key: 'fork', title: 'Create your fork', done: p.fork === 'ok' },
    { key: 'app', title: 'Install Arrow’s app on your fork', done: p.app === 'ok' },
  ];
});
const current = computed(() => steps.value.find((step) => !step.done)?.key ?? null);
</script>

<template>
  <ol class="steps" aria-label="Set up your GitHub account">
    <li v-for="(step, i) in steps" :key="step.key" :class="{ done: step.done, current: step.key === current }"
        :aria-current="step.key === current ? 'step' : undefined">
      <span class="mark" aria-hidden="true">{{ step.done ? '✓' : i + 1 }}</span>
      <div class="body">
        <strong>{{ step.title }}</strong><span v-if="step.done" class="visually-hidden"> (done)</span>
        <template v-if="step.key === current">
          <template v-if="step.key === 'connect'">
            <p>Your pull request opens under your GitHub name. Arrow only writes to the fork you choose.</p>
            <button type="button" class="primary" :disabled="busy" @click="emit('connect')">Connect GitHub</button>
          </template>
          <template v-else-if="step.key === 'cla'">
            <p v-if="personal.cla === 'unavailable'" role="alert">Arrow’s CLA list isn’t responding, so nothing can be submitted until it is.</p>
            <p v-else>Arrow takes changes only from people who have signed its CLA, and @{{ login }} hasn’t yet.</p>
            <a v-if="personal.cla !== 'unavailable'" class="button primary" :href="pin.signing_page" target="_blank"
              rel="noopener noreferrer" @click="emit('opened', 'cla')">Sign the CLA ↗</a>
            <button type="button" :disabled="busy || checking" @click="emit('check')">{{ checking ? 'Checking…' : 'Check again' }}</button>
          </template>
          <template v-else-if="step.key === 'fork'">
            <template v-if="personal.fork === 'conflict'">
              <p role="alert"><code>{{ fork }}</code> exists but isn’t a public fork of {{ upstream }}. Rename or delete it on GitHub, then check again.</p>
              <button type="button" :disabled="busy || checking" @click="emit('check')">{{ checking ? 'Checking…' : 'Check again' }}</button>
            </template>
            <template v-else>
              <p>A public copy of {{ upstream }} under @{{ login }}. Keep GitHub’s suggested name, <code>project-{{ project }}</code>.</p>
              <a class="button primary" :href="'https://github.com/' + upstream + '/fork'" target="_blank" rel="noopener noreferrer"
                @click="emit('opened', 'fork')">Create your fork ↗</a>
            </template>
          </template>
          <template v-else-if="step.key === 'app'">
            <p v-if="personal.link">Arrow’s app is installed but can’t reach your fork yet. Under Repository access, add <code>{{ fork }}</code>.</p>
            <p v-else>Arrow’s app writes your proposal’s branch to <code>{{ fork }}</code>. Give it access to that repository only.</p>
            <a class="button primary" :href="personal.link || personal.install" target="_blank" rel="noopener noreferrer"
              @click="emit('opened', 'app')">{{ personal.link ? 'Add your fork on GitHub ↗' : 'Install Arrow’s app ↗' }}</a>
          </template>
          <p v-if="waiting === step.key" class="waiting" role="status">
            Waiting for GitHub. This step completes by itself when you’re done there.
            <button type="button" class="link" :disabled="checking" @click="emit('check')">{{ checking ? 'Checking…' : 'I’m done' }}</button>
          </p>
        </template>
      </div>
    </li>
  </ol>
</template>

<style scoped src="./propose.css"></style>
<style scoped>
.steps { list-style: none; padding: 0; margin: 12px 0 4px; display: grid; gap: 4px; }
.steps li { display: flex; gap: 12px; padding: 10px 0; }
.steps li + li { border-top: 1px solid var(--border); }
.mark {
  flex: none; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%;
  border: 1px solid var(--border); font-size: 12px; font-weight: 600; color: var(--fg-muted);
}
.done .mark { border-color: transparent; background: var(--jade-a3, #20ad7a22); color: var(--jade-11, #58c69d); }
.current .mark { border-color: #5169cd; color: var(--accent-text); }
.body { min-width: 0; flex: 1; }
.body strong { display: block; font-size: 14px; font-weight: 550; line-height: 26px; }
li:not(.current):not(.done) strong { color: var(--fg-muted); font-weight: 450; }
.waiting { font-size: 13px; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>

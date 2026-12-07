import { computed } from 'vue';
import { currentProject, findProject, homePath, lastWorkspace, projects } from './nav';

// Back from a page outside the workspaces (Your Arrow, Join): the workspace
// page you were last on, else the current project's home, else Quiver's.
export const backTo = computed(() => {
  const fallback = findProject(currentProject.value) ?? projects[0];
  const path = lastWorkspace.value ?? homePath(fallback);
  const project = findProject(path.split('/')[1]?.split('?')[0]) ?? fallback;
  return { path, label: project.label };
});

/** One task of a group: whether it is ticked, and its line with any indented lines under it. */
export type Task = { done: boolean; lines: string[] };
/** One `## N. Title` section of a change's tasks.md. The number is text, because `4b` is one. */
export type TaskGroup = { number: string; title: string; tasks: Task[] };

const GROUP = /^##\s+(\d+[a-z]*)\.\s*(.*)$/;
const TASK = /^- \[( |x)\] \d+[a-z]*\.\d+\s+\S/;

/** The task groups of a tasks.md. Any heading ends a group, so what follows another heading is nobody's task. */
export function parseTasks(text: string, log: (message: string) => void = () => {}): TaskGroup[] {
  const groups: TaskGroup[] = [];
  let group: TaskGroup | null = null;
  let task: Task | null = null;
  for (const line of text.split("\n")) {
    if (/^#{1,6}\s/.test(line)) {
      const heading = line.match(GROUP);
      group = heading ? { number: heading[1], title: heading[2].trim(), tasks: [] } : null;
      if (group) groups.push(group);
      task = null;
    } else if (!group || !line.trim()) {
      continue;
    } else if (/^\s/.test(line)) {
      task?.lines.push(line.trimEnd());
    } else {
      const match = line.match(TASK);
      task = match ? { done: match[1] === "x", lines: [line.trimEnd()] } : null;
      if (task) group.tasks.push(task);
      else if (line.startsWith("- [")) log(`tasks.md: a checkbox that doesn't match, in group ${group.number}: ${line}`);
    }
  }
  return groups;
}

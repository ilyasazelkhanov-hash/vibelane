// Team server commands: `vibelane serve` runs the HTTP server, `vibelane people` manages who may use it.
import { startTeamServer } from '../hosted/app.js';
import {
  addPerson,
  deletePerson,
  listPeople,
  newInvite,
  PeopleError,
  setPersonActive,
} from '../hosted/store.js';
import { getLang } from './messages.js';

const say = (ru: string, en: string) => console.log(getLang() === 'ru' ? ru : en);
const cli = () => process.env.VIBELANE_CLI ?? 'vibelane';

export async function serve(flags: Record<string, string | boolean>): Promise<number> {
  const port = typeof flags.port === 'string' ? Number(flags.port) : undefined;
  const host = typeof flags.host === 'string' ? flags.host : undefined;
  const s = await startTeamServer({ port, host });
  say(
    `Командный сервер vibelane работает. Адрес для приложений: ${s.mcpUrl}\nДать доступ человеку: ${cli()} people add "Имя"`,
    `vibelane team server is running. Address for apps: ${s.mcpUrl}\nGive someone access: ${cli()} people add "Name"`,
  );
  await new Promise<void>((resolve) => {
    const stop = () => s.server.close(() => resolve());
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  return 0;
}

function printInvite(name: string, code: string): void {
  const url = process.env.PUBLIC_URL
    ? `${process.env.PUBLIC_URL.replace(/\/$/, '')}/mcp`
    : '<PUBLIC_URL>/mcp';
  say(
    `Код приглашения для «${name}» (работает один раз, 14 дней):\n\n  ${code}\n\nОтправьте человеку адрес ${url} и этот код. В приложении: добавить удалённый MCP-сервер по адресу, на странице входа ввести код.`,
    `Invite code for "${name}" (works once, for 14 days):\n\n  ${code}\n\nSend the person the address ${url} and this code. In the app: add a remote MCP server by address, then type the code on the sign-in page.`,
  );
}

export async function people(
  args: string[],
  flags: Record<string, string | boolean>,
): Promise<number> {
  const [action, ...rest] = args;
  const who = rest.join(' ').trim();
  const days = typeof flags.days === 'string' ? Number(flags.days) : undefined;
  try {
    switch (action) {
      case 'add': {
        const p = addPerson(who, days);
        printInvite(p.name, newInvite(p.id).code);
        return 0;
      }
      case 'invite': {
        const { code, person } = newInvite(who);
        printInvite(person.name, code);
        return 0;
      }
      case 'remove': {
        const p = setPersonActive(who, false);
        say(
          `Доступ «${p.name}» закрыт: все подключения отключены.`,
          `Access for "${p.name}" is closed: all connections are cut.`,
        );
        return 0;
      }
      case 'restore': {
        const p = setPersonActive(who, true, days);
        say(
          `Доступ «${p.name}» открыт. Новый код: ${cli()} people invite "${p.name}"`,
          `Access for "${p.name}" is open again. New code: ${cli()} people invite "${p.name}"`,
        );
        return 0;
      }
      case 'delete': {
        const p = deletePerson(who);
        say(
          `«${p.name}» убран(а) из списка. Папка с проектами осталась на диске.`,
          `"${p.name}" is off the list. Their project folder stays on disk.`,
        );
        return 0;
      }
      case 'list': {
        const list = listPeople();
        if (!list.length) {
          say(
            `Пока никого нет. Добавить: ${cli()} people add "Имя"`,
            `Nobody yet. Add someone: ${cli()} people add "Name"`,
          );
          return 0;
        }
        for (const p of list) {
          const state = p.usable
            ? getLang() === 'ru'
              ? 'доступ есть'
              : 'has access'
            : getLang() === 'ru'
              ? 'доступ закрыт'
              : 'no access';
          console.log(
            `${p.name} (${p.id}) — ${state}; ${p.connections.length} app(s), ${p.open_invites} open invite(s)`,
          );
          for (const c of p.connections)
            console.log(
              `    ${c.app}: since ${c.since.slice(0, 10)}, last ${c.last_used.slice(0, 16)}`,
            );
        }
        return 0;
      }
      default:
        say(
          `Команды:\n  ${cli()} people add "Имя" [--days 30]   добавить и выдать код\n  ${cli()} people invite "Имя"   новый код\n  ${cli()} people list   кто подключён\n  ${cli()} people remove "Имя"   закрыть доступ сразу\n  ${cli()} people restore "Имя" [--days 30]   вернуть доступ\n  ${cli()} people delete "Имя"   убрать из списка (после remove)`,
          `Commands:\n  ${cli()} people add "Name" [--days 30]   add and get a code\n  ${cli()} people invite "Name"   a new code\n  ${cli()} people list   who is connected\n  ${cli()} people remove "Name"   close access at once\n  ${cli()} people restore "Name" [--days 30]   give access back\n  ${cli()} people delete "Name"   take off the list (after remove)`,
        );
        return action ? 1 : 0;
    }
  } catch (e) {
    if (e instanceof PeopleError) {
      console.error(e.message);
      if (e.next)
        console.error(`→ ${cli()} people ${e.next}${e.next === 'list' ? '' : ` "${who}"`}`);
      return 1;
    }
    throw e;
  }
}

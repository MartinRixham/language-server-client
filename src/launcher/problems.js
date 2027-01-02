import GLib from 'gi://GLib';

import { SOURCES } from './cache.js';
import { containServer } from './container.js';
import { download, findServer } from './find-server.js';
import { LanguageClient } from './language-client.js';
import { serverFor } from './language-servers.js';
import { filesMentioning, nameAt, placesOf, withDeclared, withLinked } from './mentions.js';
import { Offer } from './offer.js';
import { projectIn } from './project.js';
import { usageSnippets } from './usages.js';

// How many places a name is in to ask a server of, as it answers for each.
const MAX_MENTIONS = 300;

// What language servers find wrong in the open files, and where what is in them
// is used and defined, and its type. `find` gives what starts a server, or null if there is none,
// and `contain` what starts it in a container, as containServer does. Both can `get`
// one that has to be downloaded, if the user accepts the offer of it.
export function problemApi(find = findServer, contain = containServer, { get = download } = {}) {
    // A promise of the client for each server that a file has needed, or of null
    // if there is none.
    let clients = new Map();

    // What serverFor gives for each file that was opened, by path. Of some, only the text says.
    const founds = new Map();
    const foundFor = (path) => founds.get(path) ?? serverFor(GLib.path_get_basename(path));

    // The client that made each file to read, by path, of what is in a library.
    const makers = new Map();

    // The problems still to give the page, by path.
    const news = new Map();

    // Gives them to the page, if it is waiting for any.
    let deliver = null;

    // What the user is still to be told, and what gives the page that.
    let notices = [];
    let deliverNotices = null;

    function stopWaitingForNotices() {
        deliverNotices?.();
        deliverNotices = null;
    }

    function stopWaiting() {
        deliver?.();
        deliver = null;
    }

    // What the user is offered to download for each server that was started.
    const offers = new Map();

    // The servers that are not there as the user declined one, or it failed to download.
    // They are offered again.
    const unmet = new Set();

    function tell(path, version, problems) {
        news.set(path, { path, version, problems });
        stopWaiting();
    }

    // Starts a server for a folder, where the file at `path` is the first to be open.
    async function start(server, folder, path) {
        const current = clients;
        const notify = (notice) => {
            if (current === clients) {
                notices.push(notice);
                stopWaitingForNotices();
            }
        };

        const offer = new Offer(server.name);
        offers.set(server, offer);
        const agrees = () => offer.agrees();

        // Both may want it, and the user is to be told only once if it cannot be had.
        let got;
        const getOnce = () => (got ??= get(server, { agrees, tell: notify }));

        try {
            const contained = await contain(server, folder, notify, getOnce, agrees);
            const argv = contained?.argv ?? await find(server, folder, getOnce);
            const project = contained?.guess && server.project ? { ...server.project, names: [] } : server.project;
            const { options, file } = contained?.options ? contained
                : argv ? await projectIn(folder, project) : {};

            if (!argv && offer.wasMade && current === clients) {
                unmet.add(server);
            }

            const configuration = await server.configuration?.(folder);
            const provided = await server.provides?.(folder) ?? [];

            // It may have been for a folder that is no longer open.
            if (!argv || current !== clients) return null;

            const client = new LanguageClient(argv, contained?.folder ?? folder, {
                ...server.options, ...options, ...server.optionsFor?.(path),
            }, (checked, version, problems) => {
                if (current === clients) {
                    tell(checked, version, problems.filter(({ message }) => !server.ignores?.test(message)));
                }
            }, {
                sources: server.sources && {
                    ...server.sources, directory: GLib.build_filenamev([SOURCES, server.sources.name ?? '']),
                },
                configuration: contained?.configuration ?? configuration,
                configurationFor: contained?.configurationFor,
                moved: contained?.moved,
                isReady: contained?.isReady,
                needsRange: server.needsRange,
                late: server.late,
                besides: server.besides,
                builds: server.builds && { ...server.builds, forget: contained?.forget },
            });

            for (const each of [...provided, ...(file ? [file] : [])]) {
                client.provide(each.path, each.language, each.text);
            }

            return client;
        }
        catch (e) {
            logError(e, `Starting ${server.command[0]}`);
            return null;
        }
        finally {
            offer.answer(false);
        }
    }

    const isMade = (path) => path.startsWith(`${SOURCES}/`);

    // The client for a file, if its server is running. One that was made to read means
    // nothing to any other.
    async function clientFor(path) {
        const client = isMade(path) ? makers.get(path)
            : await clients.get(foundFor(path)?.server);

        return client?.running ? client : null;
    }

    // The same, if the file is open, and it can be asked for that of what is in it: 'usages',
    // 'definitions' or 'types'.
    async function askableClientFor(path, what) {
        if (foundFor(path)?.server.lacks?.[what]?.test(GLib.path_get_basename(path))) return null;

        const client = await clientFor(path);

        return client?.has(path) && !client.isApart(path) ? client : null;
    }

    // The client for an open file, which has to be there.
    async function openClientFor(path) {
        const client = await clientFor(path);

        if (!client?.has(path)) {
            throw new Error('The language server has gone');
        }

        return client;
    }

    // Where what is at a place is used, in files that the server does not know are in the
    // project too, if it is one that has to be given those.
    async function usagesOf(client, folder, path, place) {
        const { server } = foundFor(path) ?? {};
        const text = client.textOf(path);
        const name = nameAt(text, place.line, place.column);
        if (!server?.lends || name === null || isMade(path)) return client.findUsages(path, place);

        const files = (await filesMentioning(folder, name, server.lends, server.firstLine))
            .filter((file) => file.path !== path)
            .map((file) => ({
                path: file.path,
                language: serverFor(GLib.path_get_basename(file.path), file.text).language,
                text: client.textOf(file.path) ?? file.text,
            }));

        return client.lend(files, async () => {
            const usages = await withDeclared(await client.findUsages(path, place), name, [{ path, text }, ...files],
                (...twin) => client.findUsages(...twin));

            if (server.omits) {
                const definitions = await client.findDefinitions(path, place);
                usages.push(...definitions.filter((definition) => server.omits.test(definition.path)));
            }

            const unlinked = [{ path, text }, ...files].filter((file) => server.unlinked?.test(file.text));
            if (!unlinked.length) return usages;

            const [asked] = placesOf(text, name).filter(({ start, end }) =>
                start.line === place.line && start.column <= place.column && place.column <= end.column);
            const mentions = unlinked.flatMap((file) =>
                placesOf(file.text, name).map((each) => ({ path: file.path, ...each }))).slice(0, MAX_MENTIONS);

            return withLinked({ path, ...asked }, usages, mentions,
                // One that is in a comment, say, has none, and some servers fail at that.
                (mention) => client.findDefinitions(mention.path, mention.start).catch(() => []));
        });
    }

    return {
        // Has the language server for a file in the folder, if there is one, look
        // for problems in it. The text is as the user has it, which may not be
        // saved, and the version is any number that goes up when it changes. If it
        // is open already, looks again, as other files may have changed.
        // If the user has just gone to it, and `mayOffer` is given, its server is
        // offered again if it is not there as they declined it before.
        async openDocument(folder, path, version, text, mayOffer = false) {
            const found = serverFor(GLib.path_get_basename(path), text);
            if (!found) return;

            founds.set(path, found);

            const isJoining = found.server.joining?.test(GLib.path_get_basename(path));
            const isWanted = !isJoining && (!clients.has(found.server) || (mayOffer && unmet.has(found.server)));

            if (!isMade(path) && isWanted) {
                unmet.delete(found.server);
                clients.set(found.server, start(found.server, folder, path));
            }

            const client = await clientFor(path);

            if (client?.has(path)) {
                client.pull(path);
            }
            else {
                client?.open(path, found.language, version, text);
            }
        },

        async changeDocument(path, version, text) {
            const client = await clientFor(path);

            if (client?.has(path)) {
                client.change(path, version, text);
            }
        },

        async saveDocument(path) {
            const client = await clientFor(path);

            if (client?.has(path)) {
                client.save(path);
            }
        },

        // Whether usages can be found of what is in an open file. Waits for its
        // server to start.
        async findsUsages(path) {
            return !!await (await askableClientFor(path, 'usages'))?.findsUsages();
        },

        // Where what is at a line and column, from 0, of an open file is used, as
        // usageSnippets gives it.
        async findUsages(folder, path, line, column) {
            const client = await openClientFor(path);
            const usages = await usagesOf(client, folder, path, { line, column });

            return usageSnippets(usages, folder, (used) => client.textOf(used));
        },

        // The same as findsUsages and findUsages, for where it is defined.
        async findsDefinitions(path) {
            return !!await (await askableClientFor(path, 'definitions'))?.findsDefinitions();
        },

        async findDefinitions(folder, path, line, column) {
            const client = await openClientFor(path);
            const definitions = await client.findDefinitions(path, { line, column });

            for (const { path: made } of definitions) {
                if (isMade(made)) {
                    makers.set(made, client);
                }
            }

            return usageSnippets(definitions, folder, (defining) => client.textOf(defining));
        },

        // The same, for its type, which is code, or null if it has none.
        async findsTypes(path) {
            return !!await (await askableClientFor(path, 'types'))?.findsTypes();
        },

        async findType(path, line, column) {
            const client = await openClientFor(path);

            return client.findType(path, { line, column });
        },

        // Waits until there are problems to tell of, and then gives
        // [{ path, version, problems }], for each file where they have changed.
        // The problems are all there are in it, as LanguageClient has them.
        async nextProblems() {
            // The page may have been loaded again, and the old one still waiting.
            stopWaiting();

            if (!news.size) {
                await new Promise((resolve) => { deliver = resolve; });
            }

            const found = [...news.values()];
            news.clear();

            return found;
        },

        // Waits until there is something to tell the user of the servers, and then
        // gives it, as an array of text.
        async nextNotices() {
            stopWaitingForNotices();

            if (!notices.length) {
                await new Promise((resolve) => { deliverNotices = resolve; });
            }

            const found = notices;
            notices = [];

            return found;
        },

        // The name of the language that a server is to be downloaded for, if the user is to
        // be asked that for an open file, or null. Waits until that is known.
        async serverOffer(path) {
            const offer = isMade(path) ? null : offers.get(foundFor(path)?.server);

            return await offer?.pending() ?? null;
        },

        // Gives the answer to that, which is whether they agree.
        answerServerOffer(path, agreed) {
            offers.get(foundFor(path)?.server)?.answer(agreed);
        },

        // Closes every document, and stops the servers.
        stopServers() {
            const stopping = clients;
            clients = new Map();
            makers.clear();
            founds.clear();
            news.clear();
            notices = [];
            unmet.clear();
            offers.forEach((offer) => offer.answer(false));
            offers.clear();

            for (const client of stopping.values()) {
                client.then((started) => started?.stop());
            }
        },
    };
}

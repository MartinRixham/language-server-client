import GLib from 'gi://GLib';

import { SOURCES } from './cache.js';
import { containServer } from './container.js';
import { download, findServer } from './find-server.js';
import { LanguageClient } from './language-client.js';
import { serverFor } from './language-servers.js';
import { projectIn } from './project.js';
import { usageSnippets } from './usages.js';

// What language servers find wrong in the open files, and where what is in them
// is used and defined, and its type. `find` gives what starts a server, or null if there is none,
// and `contain` what starts it in a container, as containServer does. Both can `get`
// one that did not come with the app, once the user has given their `consent`, which
// is kept as downloadConsent does.
export function problemApi(find = findServer, contain = containServer, {
    consent = { isGiven: () => false, give() { } }, get = download,
} = {}) {
    // A promise of the client for each server that a file has needed, or of null
    // if there is none.
    let clients = new Map();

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

    // What to ask the user, until they answer: { language, answer }, and what gives the
    // page that.
    let question = null;
    let deliverQuestion = null;

    // A promise of what they said. They are not asked twice, until the app is next run.
    let answered = null;

    function stopWaitingForQuestion() {
        deliverQuestion?.();
        deliverQuestion = null;
    }

    // Whether the user agrees to download servers, where the first is for `language`.
    async function agrees(language) {
        if (consent.isGiven()) return true;

        answered ??= new Promise((answer) => {
            question = { language, answer };
            stopWaitingForQuestion();
        });

        return answered;
    }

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

        // Both may want it, and the user is to be told only once if it cannot be had.
        let got;
        const getOnce = () => (got ??= get(server, { agrees: () => agrees(server.name), tell: notify }));

        try {
            const contained = await contain(server, folder, notify, getOnce);
            const argv = contained?.argv ?? await find(server, folder, getOnce);
            const project = contained?.guess && server.project ? { ...server.project, names: [] } : server.project;
            const { options, file } = contained?.options ? contained
                : argv ? await projectIn(folder, project) : {};

            // It may have been for a folder that is no longer open.
            if (!argv || current !== clients) return null;

            const client = new LanguageClient(argv, contained?.folder ?? folder, {
                ...server.options, ...options, ...server.optionsFor?.(path),
            }, (checked, version, problems) => {
                if (current === clients) {
                    tell(checked, version, problems);
                }
            }, {
                sources: server.sources && {
                    ...server.sources, directory: GLib.build_filenamev([SOURCES, server.sources.name ?? '']),
                },
                configuration: contained?.configuration,
                moved: contained?.moved,
                isReady: contained?.isReady,
                needsRange: server.needsRange,
            });

            if (file) {
                client.provide(file.path, file.language, file.text);
            }

            return client;
        }
        catch (e) {
            logError(e, `Starting ${server.command[0]}`);
            return null;
        }
    }

    const isMade = (path) => path.startsWith(`${SOURCES}/`);

    // The client for a file, if its server is running. One that was made to read means
    // nothing to any other.
    async function clientFor(path) {
        const client = isMade(path) ? makers.get(path)
            : await clients.get(serverFor(GLib.path_get_basename(path))?.server);

        return client?.running ? client : null;
    }

    // The client for an open file, which has to be there.
    async function openClientFor(path) {
        const client = await clientFor(path);

        if (!client?.has(path)) {
            throw new Error('The language server has gone');
        }

        return client;
    }

    return {
        // Has the language server for a file in the folder, if there is one, look
        // for problems in it. The text is as the user has it, which may not be
        // saved, and the version is any number that goes up when it changes. If it
        // is open already, looks again, as other files may have changed.
        async openDocument(folder, path, version, text) {
            const found = serverFor(GLib.path_get_basename(path));
            if (!found) return;

            if (!isMade(path) && !clients.has(found.server)) {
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
            const client = await clientFor(path);

            return !!client?.has(path) && client.findsUsages();
        },

        // Where what is at a line and column, from 0, of an open file is used, as
        // usageSnippets gives it.
        async findUsages(folder, path, line, column) {
            const client = await openClientFor(path);
            const usages = await client.findUsages(path, { line, column });

            return usageSnippets(usages, folder, (used) => client.textOf(used));
        },

        // The same as findsUsages and findUsages, for where it is defined.
        async findsDefinitions(path) {
            const client = await clientFor(path);

            return !!client?.has(path) && client.findsDefinitions();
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
            const client = await clientFor(path);

            return !!client?.has(path) && client.findsTypes();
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

        // Waits until there is something to ask the user, and then gives { language }, of
        // the first server to be downloaded if they agree. Null if the page asks again.
        async nextQuestion() {
            stopWaitingForQuestion();

            if (!question) {
                await new Promise((resolve) => { deliverQuestion = resolve; });
            }

            return question && { language: question.language };
        },

        // Gives the answer to that, which is whether they do.
        answerQuestion(agreed) {
            if (agreed) {
                consent.give();
            }

            question?.answer(agreed);
            question = null;
        },

        // Closes every document, and stops the servers.
        stopServers() {
            const stopping = clients;
            clients = new Map();
            makers.clear();
            news.clear();
            notices = [];

            for (const client of stopping.values()) {
                client.then((started) => started?.stop());
            }
        },
    };
}

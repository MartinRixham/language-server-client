import { linesIn } from './project.js';

// What Go itself says of where it builds, rather than a project of what to. More are of
// systems that few projects have code for, which are best left out.
const OWN = /^(aix|android|darwin|dragonfly|freebsd|illumos|ios|js|linux|netbsd|openbsd|plan9|solaris|unix|wasip1|windows|386|amd64|arm|arm64|loong64|mips\w*|ppc64\w*|riscv64|s390x|wasm|cgo|gc|gccgo|race|msan|asan|purego|ignore|tools?|go1)$/;

// The tags that tests ask to be built with, and that no file asks not to be, from the lines
// that do, as [{ path, line }].
export function testTagsIn(lines) {
    const wanted = new Set();
    const unwanted = new Set();

    for (const { path, line } of lines) {
        for (const [, not, tag] of line.replace(/^\/\/go:build/, '').matchAll(/(!\s*)?([\w.]+)/g)) {
            if (not) {
                unwanted.add(tag);
            }
            else if (path.endsWith('_test.go') && /^\w+$/.test(tag) && !OWN.test(tag)) {
                wanted.add(tag);
            }
        }
    }

    return [...wanted].filter((tag) => !unwanted.has(tag)).toSorted();
}

// What to tell gopls of a folder. By itself it knows nothing of tests that are only for
// when a tag is given, such as those that need a database.
export async function goSettings(folder) {
    const tags = testTagsIn(await linesIn(folder, '^//go:build ', ['*.go']));

    return { gopls: tags.length ? { buildFlags: [`-tags=${tags.join(',')}`] } : {} };
}

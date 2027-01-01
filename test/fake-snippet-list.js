// Stands in for a SnippetList, and keeps what it was last asked to show.
export class FakeSnippetList {

    // The text of the note, if it shows only that.
    note = null;

    // What it was given to show, with the HTML of each snippet's lines as
    // `marks`, if it shows code.
    shown = null;

    focuses = 0;

    focus() {
        this.focuses++;
    }

    showNote(text) {
        this.note = text;
        this.shown = null;
    }

    showFiles(files, folder, markOf, more) {
        this.note = null;
        this.shown = { files, folder, marks: files.flatMap(({ snippets }) => snippets.map(markOf)), more };
    }
}

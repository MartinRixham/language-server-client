import { Button } from './lib/button.js';
import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

// A bar that offers to download the language server for the file that is shown. It
// stays until the user answers, or goes to another file.
export class ServerOffer {

    language = '';

    cancel = new Button('Cancel', '', () => this.#answer(false));

    install = new Button('Install', '', () => this.#answer(true), ['suggested-action']);

    #onAnswer = null;

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/server-offer.html');
    }

    // onAnswer(agreed) is called once the user chooses.
    show(language, onAnswer) {
        this.#onAnswer = onAnswer;
        this.language = language;
    }

    hide() {
        this.#onAnswer = null;
        this.language = '';
    }

    #answer(agreed) {
        const onAnswer = this.#onAnswer;
        this.hide();
        onAnswer?.(agreed);
    }

    bar = new Binding({
        visible() { return !!this.language; },
    });

    text = new Binding({
        text() { return `Install the ${this.language} language server to find problems and definitions?`; },
    });
}

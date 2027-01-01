// Offers the user to download what a server for a language needs. They are asked once at
// most, and only if something turns out to be missing.
export class Offer {

    #name;

    #isOpen = false;

    #wasMade = false;

    #settle;

    #settled = new Promise((resolve) => { this.#settle = resolve; });

    #answer;

    #answered = new Promise((resolve) => { this.#answer = resolve; });

    // `name` is what the user calls the language.
    constructor(name) {
        this.#name = name;
    }

    // Whether the user was asked, whatever they said.
    get wasMade() {
        return this.#wasMade;
    }

    // Asks the user, if they have not been. A promise of whether they agree.
    agrees() {
        if (!this.#wasMade) {
            this.#wasMade = true;
            this.#isOpen = true;
            this.#settle();
        }

        return this.#answered;
    }

    // What the user is to be asked about, once it is known if they are to be. Null if
    // they are not, or have answered.
    async pending() {
        await this.#settled;

        return this.#isOpen ? this.#name : null;
    }

    // Takes the user's answer, or ends the offer if there is no more need of one. Only
    // the first counts.
    answer(agreed) {
        this.#isOpen = false;
        this.#settle();
        this.#answer(agreed);
    }
}

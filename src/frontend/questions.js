// What the app asks the user, in dialogs over the window.

// 'save', 'discard' or 'cancel', for the named files.
export function askToSave(names) {
    return app.dialogs.alert({
        heading: 'Save Changes?',
        body: `Changes that are not saved will be lost.\n\n${names.join('\n')}`,
        responses: [
            { id: 'cancel', label: '_Cancel' },
            { id: 'discard', label: '_Discard', appearance: 'destructive' },
            { id: 'save', label: '_Save', appearance: 'suggested' },
        ],
        defaultResponse: 'save',
        closeResponse: 'cancel',
    });
}

// Whether the user agrees to lose the changes to a file or directory.
export async function askToRevert(name) {
    const answer = await app.dialogs.alert({
        heading: 'Revert Changes?',
        body: `“${name}” will go back to how it was last committed, and its changes will be lost. `
            + 'New files are kept, but not staged.',
        responses: [
            { id: 'cancel', label: '_Cancel' },
            { id: 'revert', label: '_Revert', appearance: 'destructive' },
        ],
        defaultResponse: 'cancel',
        closeResponse: 'cancel',
    });

    return answer === 'revert';
}

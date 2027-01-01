import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

// What a command prints, or null if it fails, or is not there.
export async function outputOf(argv) {
    if (!GLib.find_program_in_path(argv[0])) return null;

    const process = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    const [output] = await process.communicate_utf8_async(null, null);

    return process.get_successful() ? output.trim() : null;
}

# Forgejo Issues Desklet

A Cinnamon desklet that displays open issues from a Forgejo instance and provides built-in time tracking (stopwatch) controls.

![Desklet Screenshot](screenshot.png)

## Features

- **Issue List**: View the latest open issues from any Forgejo repository.
- **Labels Support**: Displays issue labels with their original colors.
- **Time Tracking**: 
    - Start and stop stopwatches directly from your desktop.
    - View total time spent on each issue (calculated from tracked time entries).
    - Live-updating elapsed time counter for active timers.
- **Configurable**: Change instance URL, repository, limit, and refresh interval.
- **Adaptive UI**: Automatically handles dark/light themes and adjusts text contrast for labels.
- **Cinnamon Compatibility**: Works with modern Cinnamon versions (Soup 3.0 support).

## Installation

1. Copy the `forgelist@metdxt` folder to `~/.local/share/cinnamon/desklets/`.
2. Right-click your panel or desktop and select **Add Desklets**.
3. Find **Forgejo Issues** and add it to your desktop.

## Configuration

Right-click the desklet and select **Configure**.

- **Forgejo Instance URL**: e.g., `https://codeberg.org` or your self-hosted instance.
- **Access Token**: Required for private repositories and all time-tracking features.
- **Repository Owner/Name**: The path to your repository (e.g., `forgejo/forgejo`).
- **Refresh Interval**: How often the desklet polls the server (in seconds).

## Access Token Permissions

To use the full feature set, your Personal Access Token needs the following permissions:

| Feature | Required API Endpoint | Recommended Scope |
|---------|-----------------------|-------------------|
| View Public Issues | `/api/v1/repos/.../issues` | None |
| View Private Issues | `/api/v1/repos/.../issues` | `issue:read` or `repository:read` |
| Start/Stop Stopwatch | `/api/v1/repos/.../stopwatch` | **`issue:write`** |
| View Tracked Time | `/api/v1/repos/.../times` | `issue:read` |
| **Detect Active Timer** | **`/api/v1/user/stopwatches`** | **`user:read`** |

**Recommendation**: For the best experience (including the ability to see which timer is currently running when you start the desklet), create a token with:
- **`issue:write`**
- **`user:read`**

If the `user` scope is missing, the desklet will still be able to start/stop timers, but it might not be able to "remember" or display the active state of a timer started from another device until the local session is updated.

## Troubleshooting

If the desklet shows "Data Error":
1. Check your Instance URL (ensure it starts with `http://` or `https://`).
2. Verify your Access Token has the correct permissions.
3. Check `~/.xsession-errors` for detailed logs:
   ```bash
   tail -f ~/.xsession-errors | grep "Forgejo Desklet"
   ```

## License

GPL-3.0 or later.

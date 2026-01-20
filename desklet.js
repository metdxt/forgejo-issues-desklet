const St = imports.gi.St;
const Desklet = imports.ui.desklet;
const Settings = imports.ui.settings;
const Mainloop = imports.mainloop;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;

// Pick Soup version
var Soup;
try {
    const gi = imports.gi;
    gi.require_version('Soup', '3.0');
    Soup = gi.Soup;
} catch (e) {
    Soup = imports.gi.Soup;
}

// Translation support fallback
if (typeof _ === "undefined") {
    var _ = function(str) {
        return str;
    };
}

const SOUP_VERSION = Soup.get_major_version ? Soup.get_major_version() : 2;
const _httpSession = new Soup.Session();

class ForgejoIssuesDesklet extends Desklet.Desklet {
    constructor(metadata, desklet_id) {
        super(metadata, desklet_id);

        this.metadata = metadata;
        this.instance_id = desklet_id;
        this._activeStopwatches = [];
        this._issues = [];
        this._isSyncing = false;

        // Default settings
        this.url = "https://codeberg.org";
        this.token = "";
        this.owner = "forgejo";
        this.repo = "forgejo";
        this.limit = 10;
        this.refresh_interval = 15;

        try {
            this.settings = new Settings.DeskletSettings(this, this.metadata["uuid"], this.instance_id);
            this.settings.bind("url", "url", this._onSettingsChanged);
            this.settings.bind("token", "token", this._onSettingsChanged);
            this.settings.bind("owner", "owner", this._onSettingsChanged);
            this.settings.bind("repo", "repo", this._onSettingsChanged);
            this.settings.bind("limit", "limit", this._onSettingsChanged);
            this.settings.bind("refresh-interval", "refresh_interval", this._onSettingsChanged);
        } catch (e) {
            global.logError("Forgejo Desklet: Settings error: " + e.message);
        }

        this._setupUI();
        this._refresh();
        
        this._uiUpdateTimerId = Mainloop.timeout_add_seconds(60, () => {
            if (this._activeStopwatches && this._activeStopwatches.length > 0) {
                this._updateDisplay(this._issues);
            }
            return true;
        });
    }

    _setupUI() {
        this.window = new St.Bin({ x_align: St.Align.START });
        this.mainBox = new St.BoxLayout({
            vertical: true,
            style_class: "desklet-header",
            x_align: St.Align.START
        });
        this.window.add_actor(this.mainBox);

        this.headerLabel = new St.Label({
            text: _("Initializing..."),
            style: "font-weight: bold; margin-bottom: 8px;"
        });
        this.mainBox.add(this.headerLabel);

        this.contentBox = new St.BoxLayout({
            vertical: true,
            x_align: St.Align.START
        });
        this.mainBox.add(this.contentBox);

        this.setContent(this.window);
        this.setHeader(_("Forgejo Issues"));
    }

    _onSettingsChanged() {
        this._refresh();
    }

    _refresh() {
        if (this._timeoutId) {
            Mainloop.source_remove(this._timeoutId);
        }

        this._fetchData();

        if (this.refresh_interval > 0) {
            this._timeoutId = Mainloop.timeout_add_seconds(this.refresh_interval * 60, () => this._refresh());
        }
    }

    _createRequest(method, path) {
        let baseUrl = this.url.replace(/\/$/, "");
        let url = baseUrl + path;
        let message = Soup.Message.new(method, url);
        if (this.token && this.token.trim() !== "") {
            let headers = SOUP_VERSION === 3 ? message.get_request_headers() : message.request_headers;
            headers.append("Authorization", "token " + this.token);
        }
        return message;
    }

    _fetchData() {
        if (!this.url || !this.owner || !this.repo) {
            this._showError(_("Check settings"));
            return;
        }

        this._isSyncing = true;
        this._updateDisplay(this._issues);

        let issuesLoaded = false;
        let stopwatchesLoaded = (this.token && this.token.trim() !== "") ? false : true;

        const checkFinished = () => {
            if (issuesLoaded && stopwatchesLoaded) {
                this._isSyncing = false;
                this._updateDisplay(this._issues);
            }
        };

        // Fetch Issues
        let issuesPath = "/api/v1/repos/" + this.owner + "/" + this.repo + "/issues?state=open&limit=" + this.limit;
        let issuesMsg = this._createRequest("GET", issuesPath);

        const onIssuesResponse = (data) => {
            try {
                this._issues = JSON.parse(data);
                issuesLoaded = true;
                checkFinished();
            } catch (e) { 
                global.logError("Forgejo Desklet: JSON parse error on issues: " + e.message);
                this._showError(_("Data Error"));
                this._isSyncing = false;
            }
        };

        if (SOUP_VERSION === 3) {
            _httpSession.send_and_read_async(issuesMsg, 0, null, (session, result) => {
                try {
                    let bytes = session.send_and_read_finish(result);
                    if (issuesMsg.get_status() !== 200) {
                        this._showError(_("HTTP ") + issuesMsg.get_status());
                        this._isSyncing = false;
                        return;
                    }
                    onIssuesResponse(new TextDecoder().decode(bytes.get_data()));
                } catch (e) { 
                    this._showError(_("Request Failed"));
                    this._isSyncing = false;
                }
            });
        } else {
            _httpSession.queue_message(issuesMsg, (session, message) => {
                if (message.status_code === 200) {
                    let data = message.response_body.data;
                    onIssuesResponse(typeof data !== "string" ? data.toString() : data);
                } else { 
                    this._showError(_("HTTP ") + message.status_code);
                    this._isSyncing = false;
                }
            });
        }

        // Fetch Stopwatches
        if (!stopwatchesLoaded) {
            let swPath = "/api/v1/user/stopwatches";
            let swMsg = this._createRequest("GET", swPath);

            const onSwResponse = (data) => {
                try {
                    this._activeStopwatches = JSON.parse(data);
                } catch (e) {
                    global.logError("Forgejo Desklet: Stopwatch parse error: " + e.message);
                }
                stopwatchesLoaded = true;
                checkFinished();
            };

            if (SOUP_VERSION === 3) {
                _httpSession.send_and_read_async(swMsg, 0, null, (session, result) => {
                    try {
                        let bytes = session.send_and_read_finish(result);
                        if (swMsg.get_status() === 200) {
                            onSwResponse(new TextDecoder().decode(bytes.get_data()));
                        } else { stopwatchesLoaded = true; checkFinished(); }
                    } catch (e) { stopwatchesLoaded = true; checkFinished(); }
                });
            } else {
                _httpSession.queue_message(swMsg, (session, message) => {
                    if (message.status_code === 200) {
                        let data = message.response_body.data;
                        onSwResponse(typeof data !== "string" ? data.toString() : data);
                    } else { stopwatchesLoaded = true; checkFinished(); }
                });
            }
        }
    }

    _toggleTimer(issue, isActive) {
        if (this._isSyncing) return;
        this._isSyncing = true;
        this._updateDisplay(this._issues);

        let action = isActive ? "stop" : "start";
        let path = "/api/v1/repos/" + this.owner + "/" + this.repo + "/issues/" + issue.number + "/stopwatch/" + action;
        let message = this._createRequest("POST", path);

        const onFinished = (session, result) => {
            if (SOUP_VERSION === 3 && session && result) {
                try { session.send_and_read_finish(result); } catch (e) {}
            }
            this._fetchData();
        };

        if (SOUP_VERSION === 3) {
            _httpSession.send_and_read_async(message, 0, null, onFinished);
        } else {
            _httpSession.queue_message(message, onFinished);
        }
    }

    _formatElapsed(startTimeStr) {
        try {
            let start = GLib.DateTime.new_from_iso8601(startTimeStr, null);
            let now = GLib.DateTime.new_now_local();
            let diff = now.difference(start.to_local());
            let seconds = Math.floor(diff / 1000000);
            
            let h = Math.floor(seconds / 3600);
            let m = Math.floor((seconds % 3600) / 60);
            
            if (h > 0) return h + "h " + m + "m";
            return m + "m";
        } catch (e) { return ""; }
    }

    _getContrastColor(hex) {
        if (!hex) return "#000000";
        if (hex.startsWith("#")) hex = hex.slice(1);
        let r = parseInt(hex.slice(0, 2), 16);
        let g = parseInt(hex.slice(2, 4), 16);
        let b = parseInt(hex.slice(4, 6), 16);
        let brightness = (r * 299 + g * 587 + b * 114) / 1000;
        return brightness > 128 ? "#000000" : "#ffffff";
    }

    _updateDisplay(issues) {
        this.contentBox.destroy_all_children();
        this.headerLabel.set_text(this.owner + "/" + this.repo);

        if (!Array.isArray(issues) || issues.length === 0) {
            if (!this._isSyncing) {
                this.contentBox.add(new St.Label({ text: _("No open issues") }));
            }
            return;
        }

        issues.forEach((issue) => {
            let row = new St.BoxLayout({ vertical: false, x_align: St.Align.START, style: "margin-bottom: 2px;" });

            // Timer Control Box (Fixed width to prevent shifts)
            if (this.token) {
                let stopwatch = this._activeStopwatches.find(s => {
                    let s_owner = s.repo_owner_name || s.repo_owner || "";
                    let s_repo = s.repo_name || "";
                    return Number(s.issue_index) === Number(issue.number) && 
                           s_repo.toLowerCase() === this.repo.toLowerCase() && 
                           s_owner.toLowerCase() === this.owner.toLowerCase();
                });
                let isActive = !!stopwatch;

                let controlBox = new St.BoxLayout({ 
                    vertical: false, 
                    x_align: St.Align.START, 
                    style_class: "timer-control-box" 
                });

                // 1. Button (Leftmost)
                let iconName = this._isSyncing ? "view-refresh-symbolic" : (isActive ? "media-playback-stop-symbolic" : "media-playback-start-symbolic");
                let timerBtn = new St.Button({
                    style_class: "timer-button",
                    child: new St.Icon({
                        icon_name: iconName,
                        icon_size: 14,
                        style_class: isActive ? "timer-active" : "timer-inactive"
                    }),
                    reactive: !this._isSyncing
                });
                timerBtn.connect("clicked", () => this._toggleTimer(issue, isActive));
                controlBox.add(timerBtn);

                // 2. Elapsed Time (Always added to maintain width, text is empty if inactive)
                let elapsedLabel = new St.Label({
                    text: isActive ? this._formatElapsed(stopwatch.created) : "",
                    style_class: "elapsed-time"
                });
                controlBox.add(elapsedLabel);
                
                row.add(controlBox);
            }

            // Issue Title Button
            let itemBox = new St.BoxLayout({
                vertical: false,
                style: "padding: 2px 0;",
                x_align: St.Align.START
            });

            let iconName = issue.pull_request ? "git-merge-symbolic" : "git-issue-symbolic";
            itemBox.add(new St.Icon({
                icon_name: iconName,
                icon_size: 14,
                style: "margin-right: 6px;"
            }));

            let titleBox = new St.BoxLayout({ vertical: false, x_align: St.Align.START });
            let title = issue.title;
            if (title.length > 35) title = title.substring(0, 32) + "...";
            titleBox.add(new St.Label({ 
                text: "#" + issue.number + " " + title,
                style_class: "issue-title"
            }));

            if (issue.labels && issue.labels.length > 0) {
                issue.labels.forEach(labelInfo => {
                    titleBox.add(new St.Label({
                        text: labelInfo.name,
                        style_class: "issue-label",
                        style: "background-color: #" + labelInfo.color + "; color: " + this._getContrastColor(labelInfo.color) + ";"
                    }));
                });
            }

            itemBox.add(titleBox);

            let button = new St.Button({ 
                reactive: true,
                style_class: "issue-button",
                x_align: St.Align.START,
                x_fill: true
            });
            button.set_child(itemBox);
            button.connect("clicked", () => {
                Gio.app_info_launch_default_for_uri(issue.html_url, null);
            });

            row.add(button);
            this.contentBox.add(row);
        });
    }

    _showError(msg) {
        this.contentBox.destroy_all_children();
        this.headerLabel.set_text(_("Error"));
        this.contentBox.add(new St.Label({ text: msg }));
    }

    on_desklet_removed() {
        if (this._timeoutId) Mainloop.source_remove(this._timeoutId);
        if (this._uiUpdateTimerId) Mainloop.source_remove(this._uiUpdateTimerId);
    }
}

function main(metadata, desklet_id) {
    return new ForgejoIssuesDesklet(metadata, desklet_id);
}

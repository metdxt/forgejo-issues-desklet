const St = imports.gi.St;
const Desklet = imports.ui.desklet;
const Settings = imports.ui.settings;
const Mainloop = imports.mainloop;
const Gio = imports.gi.Gio;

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

        this._fetchIssues();

        if (this.refresh_interval > 0) {
            this._timeoutId = Mainloop.timeout_add_seconds(this.refresh_interval * 60, () => this._refresh());
        }
    }

    _fetchIssues() {
        if (!this.url || !this.owner || !this.repo) {
            this._showError(_("Check settings"));
            return;
        }

        let baseUrl = this.url.replace(/\/$/, "");
        let apiUrl = baseUrl + "/api/v1/repos/" + this.owner + "/" + this.repo + "/issues?state=open&limit=" + this.limit;

        if (SOUP_VERSION === 3) {
            let message = Soup.Message.new("GET", apiUrl);
            if (this.token && this.token.trim() !== "") {
                message.get_request_headers().append("Authorization", "token " + this.token);
            }

            _httpSession.send_and_read_async(message, 0, null, (session, result) => {
                try {
                    let bytes = session.send_and_read_finish(result);
                    let data = new TextDecoder().decode(bytes.get_data());
                    let issues = JSON.parse(data);
                    this._updateDisplay(issues);
                } catch (e) {
                    this._showError(_("Request Failed"));
                }
            });
        } else {
            let message = Soup.Message.new("GET", apiUrl);
            if (this.token && this.token.trim() !== "") {
                message.request_headers.append("Authorization", "token " + this.token);
            }

            _httpSession.queue_message(message, (session, message) => {
                if (message.status_code !== 200) {
                    this._showError(_("HTTP ") + message.status_code);
                    return;
                }
                try {
                    let data = message.response_body.data;
                    if (typeof data !== "string") data = data.toString();
                    let issues = JSON.parse(data);
                    this._updateDisplay(issues);
                } catch (e) {
                    this._showError(_("Data Error"));
                }
            });
        }
    }

    _getContrastColor(hex) {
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
            this.contentBox.add(new St.Label({ text: _("No open issues") }));
            return;
        }

        issues.forEach((issue) => {
            let itemBox = new St.BoxLayout({
                vertical: false,
                style: "padding: 2px 0;",
                x_align: St.Align.START
            });

            let iconName = issue.pull_request ? "git-merge-symbolic" : "git-issue-symbolic";
            let icon = new St.Icon({
                icon_name: iconName,
                icon_size: 14,
                style: "margin-right: 6px;"
            });
            itemBox.add(icon);

            let titleBox = new St.BoxLayout({ vertical: false, x_align: St.Align.START });
            
            let title = issue.title;
            if (title.length > 35) title = title.substring(0, 32) + "...";
            let labelText = "#" + issue.number + " " + title;
            
            let titleLabel = new St.Label({ 
                text: labelText,
                style_class: "issue-title"
            });
            titleBox.add(titleLabel);

            // Add labels (tags)
            if (issue.labels && issue.labels.length > 0) {
                issue.labels.forEach(labelInfo => {
                    let bgColor = "#" + labelInfo.color;
                    let textColor = this._getContrastColor(labelInfo.color);
                    let labelWidget = new St.Label({
                        text: labelInfo.name,
                        style_class: "issue-label",
                        style: "background-color: " + bgColor + "; color: " + textColor + ";"
                    });
                    titleBox.add(labelWidget);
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

            this.contentBox.add(button);
        });
    }

    _showError(msg) {
        this.contentBox.destroy_all_children();
        this.headerLabel.set_text(_("Error"));
        this.contentBox.add(new St.Label({ text: msg }));
    }

    on_desklet_removed() {
        if (this._timeoutId) {
            Mainloop.source_remove(this._timeoutId);
        }
    }
}

function main(metadata, desklet_id) {
    return new ForgejoIssuesDesklet(metadata, desklet_id);
}

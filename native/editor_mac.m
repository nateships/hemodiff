// See shell.h. Opens a file at a line in a text editor.
#import <AppKit/AppKit.h>
#include "shell.h"

// The number of the line comes after a colon, after an option, or in a URL.
typedef enum { COLON, GOTO, OPTION, PLUS, LINK, LAUNCH } LineStyle;

typedef struct {
    NSString *name;
    NSString *bundle;
    LineStyle style;
    NSString *tool;  // the command in the app, the option, or the start of the URL
    NSString *flag;
} Editor;

// If a person has more than one, the first one is the automatic selection.
static const Editor EDITORS[] = {
    {@"Visual Studio Code", @"com.microsoft.VSCode", GOTO, @"Contents/Resources/app/bin/code", nil},
    {@"Cursor", @"com.todesktop.230313mzl4w4u92", GOTO, @"Contents/Resources/app/bin/cursor", nil},
    {@"Windsurf", @"com.exafunction.windsurf", GOTO, @"Contents/Resources/app/bin/windsurf", nil},
    {@"VSCodium", @"com.vscodium", GOTO, @"Contents/Resources/app/bin/codium", nil},
    {@"Zed", @"dev.zed.Zed", COLON, @"Contents/MacOS/cli", nil},
    {@"Sublime Text", @"com.sublimetext.4", COLON, @"Contents/SharedSupport/bin/subl", nil},
    {@"BBEdit", @"com.barebones.bbedit", LINK, @"x-bbedit", nil},
    // TextMate does not decode the file URL in a txmt link. Thus it opens a
    // wrong path if the path has a space, %, #, + or a letter that is not
    // ASCII. The command of the app gets the path as it is.
    {@"TextMate", @"com.macromates.TextMate", OPTION, @"Contents/MacOS/mate", @"--line"},
    {@"CotEditor", @"com.coteditor.CotEditor", OPTION, @"Contents/SharedSupport/bin/cot", @"--line"},
    {@"MacVim", @"org.vim.MacVim", PLUS, @"Contents/bin/mvim", nil},
    {@"IntelliJ IDEA", @"com.jetbrains.intellij", LAUNCH, nil, nil},
    {@"IntelliJ IDEA CE", @"com.jetbrains.intellij.ce", LAUNCH, nil, nil},
    {@"PyCharm", @"com.jetbrains.pycharm", LAUNCH, nil, nil},
    {@"PyCharm CE", @"com.jetbrains.pycharm.ce", LAUNCH, nil, nil},
    {@"WebStorm", @"com.jetbrains.WebStorm", LAUNCH, nil, nil},
    {@"GoLand", @"com.jetbrains.goland", LAUNCH, nil, nil},
    {@"CLion", @"com.jetbrains.CLion", LAUNCH, nil, nil},
    {@"RustRover", @"com.jetbrains.rustrover", LAUNCH, nil, nil},
    {@"Android Studio", @"com.google.android.studio", LAUNCH, nil, nil},
    {@"Xcode", @"com.apple.dt.Xcode", OPTION, @"Contents/Developer/usr/bin/xed", @"--line"},
};
enum { EDITOR_COUNT = sizeof EDITORS / sizeof *EDITORS };

static NSURL *place_of(const Editor *e) {
    return [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:e->bundle];
}

static NSString *text_of(const uint8_t *bytes, uint64_t len) {
    return [[NSString alloc] initWithBytes:bytes length:len encoding:NSUTF8StringEncoding];
}

// The editor that the user selected, then the app that Finder uses for the
// file, then the first editor of the list that is installed.
static const Editor *editor_for(NSString *name, NSURL *file) {
    for (int i = 0; i < EDITOR_COUNT; i++) {
        if ([EDITORS[i].name isEqualToString:name] && place_of(&EDITORS[i]) != nil) return &EDITORS[i];
    }
    NSURL *finder = [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:file];
    NSString *bundle = finder == nil ? nil : [NSBundle bundleWithURL:finder].bundleIdentifier;
    for (int i = 0; i < EDITOR_COUNT; i++) {
        if ([EDITORS[i].bundle isEqualToString:bundle]) return &EDITORS[i];
    }
    for (int i = 0; i < EDITOR_COUNT; i++) {
        if (place_of(&EDITORS[i]) != nil) return &EDITORS[i];
    }
    return NULL;
}

static bool start(NSString *tool, NSArray<NSString *> *args) {
    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:tool];
    task.arguments = args;
    // The editor must not get HEMODIFF_APP. If it does, hemodiff with no paths
    // in a terminal of the editor opens the start screen and waits. With
    // HEMODIFF_DEV, the released hemodiff uses the settings of the development app.
    NSMutableDictionary<NSString *, NSString *> *env = [NSProcessInfo.processInfo.environment mutableCopy];
    [env removeObjectsForKeys:@[ @"HEMODIFF_APP", @"HEMODIFF_DEV" ]];
    task.environment = env;
    task.standardInput = NSFileHandle.fileHandleWithNullDevice;
    task.standardOutput = NSFileHandle.fileHandleWithNullDevice;
    task.standardError = NSFileHandle.fileHandleWithNullDevice;
    return [task launchAndReturnError:nil];
}

static bool open_line(const Editor *e, NSURL *file, uint64_t line) {
    NSString *path = file.path;
    NSString *number = [NSString stringWithFormat:@"%llu", line];
    NSString *joined = [NSString stringWithFormat:@"%@:%@", path, number];
    NSURL *app = place_of(e);
    if (e->style == LINK) {
        NSURLComponents *link = [NSURLComponents new];
        link.scheme = e->tool;
        link.host = @"open";
        link.queryItems = @[ [NSURLQueryItem queryItemWithName:@"url" value:file.absoluteString],
                             [NSURLQueryItem queryItemWithName:@"line" value:number] ];
        return [NSWorkspace.sharedWorkspace openURL:link.URL];
    }
    if (e->style == LAUNCH) {
        // The new process gives the file to the one that runs, and stops.
        NSWorkspaceOpenConfiguration *how = [NSWorkspaceOpenConfiguration configuration];
        how.createsNewApplicationInstance = YES;
        how.arguments = @[ @"--line", number, path ];
        [NSWorkspace.sharedWorkspace openApplicationAtURL:app configuration:how completionHandler:nil];
        return true;
    }
    NSString *tool = [app.path stringByAppendingPathComponent:e->tool];
    switch (e->style) {
        case GOTO: return start(tool, @[ @"--goto", joined ]);
        case OPTION: return start(tool, @[ e->flag, number, path ]);
        case PLUS: return start(tool, @[ [@"+" stringByAppendingString:number], path ]);
        default: return start(tool, @[ joined ]);
    }
}

bool hemodiff_shell_edit(const uint8_t *name, uint64_t name_len, const uint8_t *path, uint64_t path_len, uint64_t line) {
    NSString *editor = text_of(name, name_len);
    NSURL *file = [NSURL fileURLWithPath:text_of(path, path_len)];
    if ([editor hasPrefix:@"/"]) return start(editor, @[ file.path, [NSString stringWithFormat:@"%llu", line] ]);
    const Editor *e = editor_for(editor, file);
    if (e != NULL && open_line(e, file, line)) return true;
    // No editor that takes a line, so open the file as Finder does.
    return [NSWorkspace.sharedWorkspace openURL:file];
}

@interface HemoEditors : NSObject
@end
@implementation HemoEditors
- (void)editor:(NSMenuItem *)item {
    hemodiff_shell_post(HEMO_EDITOR, [(NSString *)item.representedObject dataUsingEncoding:NSUTF8StringEncoding]);
}
@end

void hemodiff_shell_editors(const uint8_t *name, uint64_t len) {
    static HemoEditors *target;
    if (target == nil) target = [HemoEditors new];
    NSString *used = text_of(name, len);
    NSMutableArray<NSString *> *names = [NSMutableArray arrayWithObject:@""];
    for (int i = 0; i < EDITOR_COUNT; i++) {
        if (place_of(&EDITORS[i]) != nil) [names addObject:EDITORS[i].name];
    }
    // A command from the settings file.
    if ([used hasPrefix:@"/"]) [names addObject:used];
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"Editor"];
    for (NSString *each in names) {
        NSString *title = each.length == 0 ? @"Automatic" : [each hasPrefix:@"/"] ? each.lastPathComponent : each;
        NSMenuItem *item = [menu addItemWithTitle:title action:@selector(editor:) keyEquivalent:@""];
        item.target = target;
        item.representedObject = each;
        if ([each isEqualToString:used]) item.state = NSControlStateValueOn;
        if (each.length == 0) [menu addItem:NSMenuItem.separatorItem];
    }
    [menu popUpMenuPositioningItem:nil atLocation:NSEvent.mouseLocation inView:nil];
}

// ================================================================================================
// Lua 5.4 標準ライブラリ静的定義（補完・ホバー・シグネチャヘルプ用）
// ================================================================================================

import type * as monaco from "monaco-editor";
import { CompletionItemKind } from "../protocol";

export type LuaParamDef = {
    label: string;
    documentation?: string;
};

export type LuaEntryDef = {
    name: string;
    kind: monaco.languages.CompletionItemKind;
    /** 関数・メソッドの場合はシグネチャ表記（例: "math.floor(x)"） */
    signature?: string;
    /** 型や返り値の短い要約（補完候補右側の detail 用） */
    detail?: string;
    parameters?: readonly LuaParamDef[];
    documentation: string;
};

const fn = (
    name: string,
    signature: string,
    params: readonly string[],
    documentation: string,
    detail?: string,
): LuaEntryDef => ({
    name,
    kind: CompletionItemKind.Function,
    signature,
    ...(detail !== undefined ? { detail } : { detail: signature }),
    parameters: params.map((label) => ({ label })),
    documentation,
});

const method = (
    name: string,
    signature: string,
    params: readonly string[],
    documentation: string,
    detail?: string,
): LuaEntryDef => ({
    name,
    kind: CompletionItemKind.Method,
    signature,
    ...(detail !== undefined ? { detail } : { detail: signature }),
    parameters: params.map((label) => ({ label })),
    documentation,
});

const constant = (name: string, detail: string, documentation: string): LuaEntryDef => ({
    name,
    kind: CompletionItemKind.Constant,
    detail,
    documentation,
});

const field = (name: string, detail: string, documentation: string): LuaEntryDef => ({
    name,
    kind: CompletionItemKind.Field,
    detail,
    documentation,
});

export const LUA_KEYWORDS: readonly string[] = [
    "and",
    "break",
    "do",
    "else",
    "elseif",
    "end",
    "false",
    "for",
    "function",
    "goto",
    "if",
    "in",
    "local",
    "nil",
    "not",
    "or",
    "repeat",
    "return",
    "then",
    "true",
    "until",
    "while",
];

export const LUA_GLOBALS: readonly LuaEntryDef[] = [
    field("_G", "table", "Global environment table."),
    constant("_VERSION", "string", 'String containing the running Lua version (e.g. "Lua 5.4").'),
    fn(
        "assert",
        "assert(v, message?)",
        ["v", "message?"],
        "Raises an error if v is false or nil; otherwise returns all its arguments.",
    ),
    fn("collectgarbage", "collectgarbage(opt?, arg?)", ["opt?", "arg?"], "Generic interface to the garbage collector."),
    fn("dofile", "dofile(filename?)", ["filename?"], "Executes the contents of the named Lua file."),
    fn("error", "error(message, level?)", ["message", "level?"], "Raises an error with message as the error object."),
    fn(
        "getmetatable",
        "getmetatable(object)",
        ["object"],
        "Returns the metatable of the given object, or nil if it does not have one.",
    ),
    fn(
        "ipairs",
        "ipairs(t)",
        ["t"],
        "Returns an iterator function, table t, and 0 for iterating integer keys 1, 2, ...",
    ),
    fn(
        "load",
        "load(chunk, chunkname?, mode?, env?)",
        ["chunk", "chunkname?", "mode?", "env?"],
        "Loads a chunk from a string or reader function.",
    ),
    fn(
        "loadfile",
        "loadfile(filename?, mode?, env?)",
        ["filename?", "mode?", "env?"],
        "Loads a chunk from a file without executing it.",
    ),
    fn("next", "next(table, index?)", ["table", "index?"], "Allows traversing all fields of a table."),
    fn("pairs", "pairs(t)", ["t"], "Returns next, t, and nil so that a generic for iterates all key-value pairs of t."),
    fn(
        "pcall",
        "pcall(f, ...)",
        ["f", "..."],
        "Calls function f in protected mode, returning status boolean and results or error.",
    ),
    fn("print", "print(...)", ["..."], "Prints arguments separated by tabs followed by a newline to stdout."),
    fn("rawequal", "rawequal(v1, v2)", ["v1", "v2"], "Checks whether v1 == v2 without invoking __eq."),
    fn("rawget", "rawget(table, index)", ["table", "index"], "Gets table[index] without invoking __index."),
    fn("rawlen", "rawlen(v)", ["v"], "Returns the length of table or string v without invoking __len."),
    fn(
        "rawset",
        "rawset(table, index, value)",
        ["table", "index", "value"],
        "Sets table[index] = value without invoking __newindex.",
    ),
    fn("require", "require(modname)", ["modname"], "Loads the given module."),
    fn(
        "select",
        "select(index, ...)",
        ["index", "..."],
        'If index is "#", returns the total number of extra arguments; otherwise returns arguments from index.',
    ),
    fn(
        "setmetatable",
        "setmetatable(table, metatable)",
        ["table", "metatable"],
        "Sets the metatable for the given table.",
    ),
    fn(
        "tonumber",
        "tonumber(e, base?)",
        ["e", "base?"],
        "Tries to convert its argument to a number, returning nil on failure.",
    ),
    fn("tostring", "tostring(v)", ["v"], "Converts a value of any type to a string."),
    fn(
        "type",
        "type(v)",
        ["v"],
        'Returns the type name of v ("nil", "number", "string", "boolean", "table", "function", "thread", "userdata").',
    ),
    fn(
        "warn",
        "warn(msg1, ...)",
        ["msg1", "..."],
        "Emits a warning with a message composed by concatenating arguments.",
    ),
    fn(
        "xpcall",
        "xpcall(f, msgh, ...)",
        ["f", "msgh", "..."],
        "Like pcall, but sets msgh as the message handler on error.",
    ),
];

export const LUA_MODULES: Readonly<Record<string, readonly LuaEntryDef[]>> = {
    math: [
        fn("abs", "math.abs(x)", ["x"], "Returns the absolute value of x."),
        fn("acos", "math.acos(x)", ["x"], "Returns the arc cosine of x (in radians)."),
        fn("asin", "math.asin(x)", ["x"], "Returns the arc sine of x (in radians)."),
        fn("atan", "math.atan(y, x?)", ["y", "x?"], "Returns the arc tangent of y/x (in radians)."),
        fn("ceil", "math.ceil(x)", ["x"], "Returns the smallest integral value >= x."),
        fn("cos", "math.cos(x)", ["x"], "Returns the cosine of x (assumed to be in radians)."),
        fn("deg", "math.deg(x)", ["x"], "Converts the angle x from radians to degrees."),
        fn("exp", "math.exp(x)", ["x"], "Returns e^x."),
        fn("floor", "math.floor(x)", ["x"], "Returns the largest integral value <= x."),
        fn("fmod", "math.fmod(x, y)", ["x", "y"], "Returns the remainder of x/y that rounds towards zero."),
        constant("huge", "number", "Float value larger than any other numeric value (Infinity)."),
        fn("log", "math.log(x, base?)", ["x", "base?"], "Returns the logarithm of x in the given base (default e)."),
        fn("max", "math.max(x, ...)", ["x", "..."], "Returns the argument with the maximum value."),
        constant("maxinteger", "integer", "An integer with the maximum value for an integer (2^63 - 1)."),
        fn("min", "math.min(x, ...)", ["x", "..."], "Returns the argument with the minimum value."),
        constant("mininteger", "integer", "An integer with the minimum value for an integer (-2^63)."),
        fn("modf", "math.modf(x)", ["x"], "Returns the integral part of x and the fractional part of x."),
        constant("pi", "number", "The value of pi."),
        fn("rad", "math.rad(x)", ["x"], "Converts the angle x from degrees to radians."),
        fn(
            "random",
            "math.random(m?, n?)",
            ["m?", "n?"],
            "Returns a pseudo-random float in [0,1), integer in [1,m], or integer in [m,n].",
        ),
        fn(
            "randomseed",
            "math.randomseed(x?, y?)",
            ["x?", "y?"],
            "Sets x and y as the seed for the pseudo-random generator.",
        ),
        fn("sin", "math.sin(x)", ["x"], "Returns the sine of x (assumed to be in radians)."),
        fn("sqrt", "math.sqrt(x)", ["x"], "Returns the square root of x."),
        fn("tan", "math.tan(x)", ["x"], "Returns the tangent of x (assumed to be in radians)."),
        fn("tointeger", "math.tointeger(x)", ["x"], "Converts x to an integer if possible, otherwise returns nil."),
        fn("type", "math.type(x)", ["x"], 'Returns "integer", "float", or fail if x is not a number.'),
        fn(
            "ult",
            "math.ult(m, n)",
            ["m", "n"],
            "Returns true if integer m is below integer n when compared as unsigned.",
        ),
    ],
    string: [
        fn(
            "byte",
            "string.byte(s, i?, j?)",
            ["s", "i?", "j?"],
            "Returns the internal numeric codes of characters s[i..j].",
        ),
        fn("char", "string.char(...)", ["..."], "Returns a string built from integer byte values."),
        fn(
            "dump",
            "string.dump(function, strip?)",
            ["function", "strip?"],
            "Returns a binary representation of the given function.",
        ),
        fn(
            "find",
            "string.find(s, pattern, init?, plain?)",
            ["s", "pattern", "init?", "plain?"],
            "Looks for the first match of pattern in s.",
        ),
        fn(
            "format",
            "string.format(formatstring, ...)",
            ["formatstring", "..."],
            "Returns a formatted string following printf-like directives.",
        ),
        fn(
            "gmatch",
            "string.gmatch(s, pattern, init?)",
            ["s", "pattern", "init?"],
            "Returns an iterator function over all matches of pattern in s.",
        ),
        fn(
            "gsub",
            "string.gsub(s, pattern, repl, n?)",
            ["s", "pattern", "repl", "n?"],
            "Returns a copy of s with occurrences of pattern replaced by repl.",
        ),
        fn("len", "string.len(s)", ["s"], "Returns the byte length of string s."),
        fn(
            "lower",
            "string.lower(s)",
            ["s"],
            "Returns a copy of s with all uppercase ASCII letters converted to lowercase.",
        ),
        fn(
            "match",
            "string.match(s, pattern, init?)",
            ["s", "pattern", "init?"],
            "Looks for the first match of pattern in s and returns its captures.",
        ),
        fn(
            "pack",
            "string.pack(fmt, v1, v2, ...)",
            ["fmt", "v1", "v2", "..."],
            "Returns a binary string containing values packed according to fmt.",
        ),
        fn(
            "packsize",
            "string.packsize(fmt)",
            ["fmt"],
            "Returns the size of a string resulting from string.pack(fmt).",
        ),
        fn(
            "rep",
            "string.rep(s, n, sep?)",
            ["s", "n", "sep?"],
            "Returns the concatenation of n copies of string s separated by sep.",
        ),
        fn("reverse", "string.reverse(s)", ["s"], "Returns a string that is the byte-wise reverse of s."),
        fn(
            "sub",
            "string.sub(s, i, j?)",
            ["s", "i", "j?"],
            "Returns the substring of s from index i to j (default -1).",
        ),
        fn(
            "unpack",
            "string.unpack(fmt, s, pos?)",
            ["fmt", "s", "pos?"],
            "Unpacks values packed in string s according to fmt.",
        ),
        fn(
            "upper",
            "string.upper(s)",
            ["s"],
            "Returns a copy of s with all lowercase ASCII letters converted to uppercase.",
        ),
    ],
    table: [
        fn(
            "concat",
            "table.concat(list, sep?, i?, j?)",
            ["list", "sep?", "i?", "j?"],
            "Concatenates list[i..j] into a string separated by sep.",
        ),
        fn(
            "insert",
            "table.insert(list, pos?, value)",
            ["list", "pos?", "value"],
            "Inserts element value at position pos (default #list + 1).",
        ),
        fn(
            "move",
            "table.move(a1, f, e, t, a2?)",
            ["a1", "f", "e", "t", "a2?"],
            "Moves elements from a1[f..e] to a2 (default a1) starting at t.",
        ),
        fn("pack", "table.pack(...)", ["..."], 'Returns a new table with all arguments stored in 1..n and field "n".'),
        fn(
            "remove",
            "table.remove(list, pos?)",
            ["list", "pos?"],
            "Removes and returns the element at position pos (default #list).",
        ),
        fn(
            "sort",
            "table.sort(list, comp?)",
            ["list", "comp?"],
            "Sorts list elements in-place in ascending order or using comp(a, b).",
        ),
        fn(
            "unpack",
            "table.unpack(list, i?, j?)",
            ["list", "i?", "j?"],
            "Returns elements list[i], ..., list[j] as multiple return values.",
        ),
    ],
    io: [
        fn("close", "io.close(file?)", ["file?"], "Closes file, or the default output file if no argument is given."),
        fn("flush", "io.flush()", [], "Saves any written data to the default output file."),
        fn("input", "io.input(file?)", ["file?"], "Gets or sets the default input file."),
        fn(
            "lines",
            "io.lines(filename?, ...)",
            ["filename?", "..."],
            "Returns an iterator function that reads lines/formats from file or default input.",
        ),
        fn("open", "io.open(filename, mode?)", ["filename", "mode?"], "Opens a file in the specified mode."),
        fn("output", "io.output(file?)", ["file?"], "Gets or sets the default output file."),
        fn(
            "popen",
            "io.popen(prog, mode?)",
            ["prog", "mode?"],
            "Starts program prog in a separated process (unsupported in Alcove WASI).",
        ),
        fn(
            "read",
            "io.read(...)",
            ["..."],
            'Reads from default input according to formats ("*n", "*l", "*L", "*a", number).',
        ),
        field("stderr", "file", "Standard error file handle."),
        field("stdin", "file", "Standard input file handle."),
        field("stdout", "file", "Standard output file handle."),
        fn("tmpfile", "io.tmpfile()", [], "Returns a handle for a temporary file."),
        fn(
            "type",
            "io.type(obj)",
            ["obj"],
            'Checks whether obj is a valid file handle ("file", "closed file", or fail).',
        ),
        fn("write", "io.write(...)", ["..."], "Writes arguments to the default output file."),
    ],
    os: [
        fn("clock", "os.clock()", [], "Returns an approximation of CPU time in seconds used by the program."),
        fn(
            "date",
            "os.date(format?, time?)",
            ["format?", "time?"],
            "Returns a string or table containing date and time.",
        ),
        fn(
            "difftime",
            "os.difftime(t2, t1)",
            ["t2", "t1"],
            "Returns the difference in seconds from time t1 to time t2.",
        ),
        fn(
            "execute",
            "os.execute(command?)",
            ["command?"],
            "Passes command to be executed by an operating system shell.",
        ),
        fn("exit", "os.exit(code?, close?)", ["code?", "close?"], "Terminates the host program."),
        fn(
            "getenv",
            "os.getenv(varname)",
            ["varname"],
            "Returns the value of the process environment variable varname.",
        ),
        fn("remove", "os.remove(filename)", ["filename"], "Deletes the file with the given name."),
        fn("rename", "os.rename(oldname, newname)", ["oldname", "newname"], "Renames file oldname to newname."),
        fn(
            "setlocale",
            "os.setlocale(locale, category?)",
            ["locale", "category?"],
            "Sets the current locale of the program.",
        ),
        fn("time", "os.time(table?)", ["table?"], "Returns the current time or a time represented by the given table."),
        fn("tmpname", "os.tmpname()", [], "Returns a string with a file name that can be used for a temporary file."),
    ],
    utf8: [
        fn("char", "utf8.char(...)", ["..."], "Converts integer code points to a UTF-8 encoded string."),
        constant("charpattern", "string", "Pattern that matches exactly one UTF-8 byte sequence."),
        fn(
            "codepoint",
            "utf8.codepoint(s, i?, j?, lax?)",
            ["s", "i?", "j?", "lax?"],
            "Returns the code points of characters in s between byte positions i and j.",
        ),
        fn(
            "codes",
            "utf8.codes(s, lax?)",
            ["s", "lax?"],
            "Iterates over byte position and code point for all characters in s.",
        ),
        fn(
            "len",
            "utf8.len(s, i?, j?, lax?)",
            ["s", "i?", "j?", "lax?"],
            "Returns the number of UTF-8 characters in s between byte positions i and j.",
        ),
        fn(
            "offset",
            "utf8.offset(s, n, i?)",
            ["s", "n", "i?"],
            "Returns the byte position where the n-th character starts.",
        ),
    ],
    coroutine: [
        fn(
            "close",
            "coroutine.close(co)",
            ["co"],
            "Closes coroutine co, closing all its pending to-be-closed variables.",
        ),
        fn("create", "coroutine.create(f)", ["f"], "Creates a new coroutine with body f."),
        fn("isyieldable", "coroutine.isyieldable(co?)", ["co?"], "Returns true when the coroutine can yield."),
        fn("resume", "coroutine.resume(co, ...)", ["co", "..."], "Starts or continues the execution of coroutine co."),
        fn(
            "running",
            "coroutine.running()",
            [],
            "Returns the running coroutine plus a boolean indicating if it is the main one.",
        ),
        fn(
            "status",
            "coroutine.status(co)",
            ["co"],
            'Returns the status of coroutine co ("running", "suspended", "normal", "dead").',
        ),
        fn("wrap", "coroutine.wrap(f)", ["f"], "Creates a new coroutine and returns a function that resumes it."),
        fn("yield", "coroutine.yield(...)", ["..."], "Suspends the execution of the calling coroutine."),
    ],
    package: [
        constant("config", "string", "String describing compile-time package configurations."),
        field("cpath", "string", "Path used by require to search for a C loader."),
        field("loaded", "table", "Table used by require to control which modules are already loaded."),
        fn(
            "loadlib",
            "package.loadlib(libname, funcname)",
            ["libname", "funcname"],
            "Dynamically links the host program with C library libname.",
        ),
        field("path", "string", "Path used by require to search for a Lua loader."),
        field("preload", "table", "Table to store loaders for specific modules."),
        field("searchers", "table", "Table used by require to control how to load modules."),
        fn(
            "searchpath",
            "package.searchpath(name, path, sep?, rep?)",
            ["name", "path", "sep?", "rep?"],
            "Searches for the given name in the given path.",
        ),
    ],
    debug: [
        fn("debug", "debug.debug()", [], "Enters an interactive mode with the user."),
        fn("gethook", "debug.gethook(thread?)", ["thread?"], "Returns the current hook settings of the thread."),
        fn(
            "getinfo",
            "debug.getinfo(thread?, f, what?)",
            ["thread?", "f", "what?"],
            "Returns a table with information about a function.",
        ),
        fn(
            "getlocal",
            "debug.getlocal(thread?, f, local)",
            ["thread?", "f", "local"],
            "Returns the name and value of a local variable.",
        ),
        fn("getmetatable", "debug.getmetatable(value)", ["value"], "Returns the metatable of the given value."),
        fn("getregistry", "debug.getregistry()", [], "Returns the registry table."),
        fn(
            "getupvalue",
            "debug.getupvalue(f, up)",
            ["f", "up"],
            "Returns the name and value of an upvalue of function f.",
        ),
        fn(
            "getuservalue",
            "debug.getuservalue(u, n?)",
            ["u", "n?"],
            "Returns the n-th user value associated with userdata u.",
        ),
        fn(
            "sethook",
            "debug.sethook(thread?, hook, mask, count?)",
            ["thread?", "hook", "mask", "count?"],
            "Sets the given function as a hook.",
        ),
        fn(
            "setlocal",
            "debug.setlocal(thread?, level, local, value)",
            ["thread?", "level", "local", "value"],
            "Assigns value to a local variable.",
        ),
        fn(
            "setmetatable",
            "debug.setmetatable(value, table)",
            ["value", "table"],
            "Sets the metatable for the given value.",
        ),
        fn(
            "setupvalue",
            "debug.setupvalue(f, up, value)",
            ["f", "up", "value"],
            "Assigns value to an upvalue of function f.",
        ),
        fn(
            "setuservalue",
            "debug.setuservalue(udata, value, n?)",
            ["udata", "value", "n?"],
            "Sets the given value as the n-th user value for udata.",
        ),
        fn(
            "traceback",
            "debug.traceback(thread?, message?, level?)",
            ["thread?", "message?", "level?"],
            "Returns a string with a traceback of the call stack.",
        ),
        fn("upvalueid", "debug.upvalueid(f, n)", ["f", "n"], "Returns a unique identifier for the n-th upvalue of f."),
        fn(
            "upvaluejoin",
            "debug.upvaluejoin(f1, n1, f2, n2)",
            ["f1", "n1", "f2", "n2"],
            "Makes the n1-th upvalue of f1 refer to the n2-th upvalue of f2.",
        ),
    ],
};

export const LUA_MODULE_DOCS: Readonly<Record<string, string>> = {
    math: "Standard mathematical functions and constants.",
    string: "String manipulation functions.",
    table: "Generic functions for table/list manipulation.",
    io: "Input and output facilities.",
    os: "Operating system facilities.",
    utf8: "Basic support for UTF-8 encoding.",
    coroutine: "Coroutine manipulation functions.",
    package: "Package loading and module path utilities.",
    debug: "Debugging interface.",
};

export const LUA_FILE_METHODS: readonly LuaEntryDef[] = [
    method("close", "file:close()", [], "Closes file."),
    method("flush", "file:flush()", [], "Saves any written data to file."),
    method("lines", "file:lines(...)", ["..."], "Returns an iterator function that reads from file."),
    method("read", "file:read(...)", ["..."], 'Reads from file according to formats ("*n", "*l", "*L", "*a", number).'),
    method("seek", "file:seek(whence?, offset?)", ["whence?", "offset?"], "Sets and gets the file position."),
    method("setvbuf", "file:setvbuf(mode, size?)", ["mode", "size?"], "Sets the buffering mode for an output file."),
    method("write", "file:write(...)", ["..."], "Writes values to file."),
];

export const LUA_STRING_METHODS: readonly LuaEntryDef[] = LUA_MODULES.string!.filter(
    (entry) => entry.kind === CompletionItemKind.Function && entry.parameters?.[0]?.label === "s",
).map((entry) => {
    const restParams = (entry.parameters ?? []).slice(1);
    const paramList = restParams.map((p) => p.label).join(", ");
    const signature = `s:${entry.name}(${paramList})`;
    return method(
        entry.name,
        signature,
        restParams.map((p) => p.label),
        entry.documentation,
    );
});

export const LUA_MODULE_NAMES: readonly string[] = Object.keys(LUA_MODULES);

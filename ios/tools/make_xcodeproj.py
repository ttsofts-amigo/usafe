"""Sinh USafe.xcodeproj/project.pbxproj từ danh sách file trong thư mục ios/.

Chạy lại sau khi thêm/bớt file .swift:  python3 tools/make_xcodeproj.py
(Cách khác: dùng XcodeGen với project.yml.)
"""
import hashlib, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def oid(*parts):
    return hashlib.md5("/".join(parts).encode()).hexdigest()[:24].upper()

objects = {}
def add(key, isa, **fields):
    objects[key] = {"isa": isa, **fields}
    return key

def swift_files(folder):
    return sorted(f for f in os.listdir(os.path.join(ROOT, folder)) if f.endswith(".swift"))

FILETYPES = {".swift": "sourcecode.swift", ".plist": "text.plist.xml", ".entitlements": "text.plist.entitlements",
             ".xcconfig": "text.xcconfig", ".xcassets": "folder.assetcatalog",
             ".xcprivacy": "text.xml", ".strings": "text.plist.strings"}
LANGS = ["en", "vi"]

def fileref(path):
    name = os.path.basename(path)
    ext = os.path.splitext(name)[1]
    return add(oid("ref", path), "PBXFileReference", lastKnownFileType=FILETYPES[ext], path=name, sourceTree="<group>")

PROJECT = oid("project")

# --- Tệp và nhóm ---
groups = {}
def group(folder, extra=()):
    files = [f"{folder}/{f}" for f in swift_files(folder)] + [f"{folder}/{e}" for e in extra]
    refs = [fileref(p) for p in files]
    groups[folder] = {os.path.basename(p): r for p, r in zip(files, refs)}
    return add(oid("group", folder), "PBXGroup", children=refs, path=folder, sourceTree="<group>")

g_app = group("USafe", ["Assets.xcassets", "Info.plist", "USafe.entitlements", "PrivacyInfo.xcprivacy"])
g_ext = group("AutoFill", ["Info.plist", "AutoFill.entitlements", "PrivacyInfo.xcprivacy"])
g_shared = group("Shared")

# Bản dịch: Shared/<lang>.lproj/<tên>.strings, dùng chung cho app và AutoFill.
def variant(name):
    kids = [add(oid("ref", "Shared", lang, name), "PBXFileReference", lastKnownFileType="text.plist.strings",
                name=lang, path=f"{lang}.lproj/{name}", sourceTree="<group>") for lang in LANGS]
    return add(oid("variant", name), "PBXVariantGroup", children=kids, name=name, sourceTree="<group>")
LOC = [variant("Localizable.strings"), variant("InfoPlist.strings")]
objects[g_shared]["children"] += LOC
config_ref = fileref("Config.xcconfig")

APP_PRODUCT = add(oid("product", "app"), "PBXFileReference", explicitFileType="wrapper.application", includeInIndex="0",
                  path="USafe.app", sourceTree="BUILT_PRODUCTS_DIR")
EXT_PRODUCT = add(oid("product", "ext"), "PBXFileReference", explicitFileType="wrapper.app-extension", includeInIndex="0",
                  path="AutoFill.appex", sourceTree="BUILT_PRODUCTS_DIR")
g_products = add(oid("group", "Products"), "PBXGroup", children=[APP_PRODUCT, EXT_PRODUCT], name="Products", sourceTree="<group>")
g_main = add(oid("group", "main"), "PBXGroup", children=[config_ref, g_app, g_ext, g_shared, g_products], sourceTree="<group>")

# --- Gói Swift cục bộ VaultCore ---
PKG = add(oid("pkg", "VaultCore"), "XCLocalSwiftPackageReference", relativePath="VaultCore")
def pkg_product(target):
    return add(oid("pkgprod", target), "XCSwiftPackageProductDependency", package=PKG, productName="VaultCore")

def buildfile(target, ref, **extra):
    return add(oid("bf", target, ref), "PBXBuildFile", fileRef=ref, **extra)

def sources_phase(target, folders):
    files = [buildfile(target, groups[f][n]) for f in folders for n in groups[f] if n.endswith(".swift")]
    return add(oid("phase", target, "sources"), "PBXSourcesBuildPhase", buildActionMask="2147483647", files=files,
               runOnlyForDeploymentPostprocessing="0")

def frameworks_phase(target, product_dep):
    bf = add(oid("bf", target, "VaultCore"), "PBXBuildFile", productRef=product_dep)
    return add(oid("phase", target, "frameworks"), "PBXFrameworksBuildPhase", buildActionMask="2147483647", files=[bf],
               runOnlyForDeploymentPostprocessing="0")

def resources_phase(target, refs):
    return add(oid("phase", target, "resources"), "PBXResourcesBuildPhase", buildActionMask="2147483647",
               files=[buildfile(target, r) for r in refs], runOnlyForDeploymentPostprocessing="0")

def config_list(name, debug, release, base=None):
    def cfg(cname, settings):
        f = {"buildSettings": settings, "name": cname}
        if base: f["baseConfigurationReference"] = base
        return add(oid("cfg", name, cname), "XCBuildConfiguration", **f)
    return add(oid("cfglist", name), "XCConfigurationList", buildConfigurations=[cfg("Debug", debug), cfg("Release", release)],
               defaultConfigurationIsVisible="0", defaultConfigurationName="Release")

COMMON_TARGET = {
    "CODE_SIGN_STYLE": "Automatic",
    "CURRENT_PROJECT_VERSION": "$(CURRENT_PROJECT_VERSION)",
    "MARKETING_VERSION": "$(MARKETING_VERSION)",
    "GENERATE_INFOPLIST_FILE": "YES",
    "INFOPLIST_KEY_CFBundleDisplayName": "uSafe",
    "INFOPLIST_KEY_NSFaceIDUsageDescription": "Dùng Face ID để mở uSafe.",
    "SWIFT_EMIT_LOC_STRINGS": "YES",
    "SWIFT_VERSION": "5.0",
    "TARGETED_DEVICE_FAMILY": "1,2",
}

# --- Target phần AutoFill ---
ext_dep = pkg_product("AutoFill")
ext_settings = {**COMMON_TARGET,
    "CODE_SIGN_ENTITLEMENTS": "AutoFill/AutoFill.entitlements",
    "INFOPLIST_FILE": "AutoFill/Info.plist",
    "LD_RUNPATH_SEARCH_PATHS": ["$(inherited)", "@executable_path/Frameworks", "@executable_path/../../Frameworks"],
    "PRODUCT_BUNDLE_IDENTIFIER": "$(APP_BUNDLE_ID).autofill",
    "PRODUCT_NAME": "$(TARGET_NAME)",
    "SKIP_INSTALL": "YES",
}
EXT = add(oid("target", "AutoFill"), "PBXNativeTarget",
          buildConfigurationList=config_list("AutoFill", ext_settings, ext_settings),
          buildPhases=[sources_phase("AutoFill", ["AutoFill", "Shared"]), frameworks_phase("AutoFill", ext_dep),
                       resources_phase("AutoFill", [groups["AutoFill"]["PrivacyInfo.xcprivacy"], *LOC])],
          buildRules=[], dependencies=[], name="AutoFill", packageProductDependencies=[ext_dep], productName="AutoFill",
          productReference=EXT_PRODUCT, productType="com.apple.product-type.app-extension")

# --- Target app ---
app_dep = pkg_product("USafe")
proxy = add(oid("proxy", "AutoFill"), "PBXContainerItemProxy", containerPortal=PROJECT, proxyType="1",
            remoteGlobalIDString=EXT, remoteInfo="AutoFill")
tdep = add(oid("tdep", "AutoFill"), "PBXTargetDependency", target=EXT, targetProxy=proxy)
embed = add(oid("phase", "USafe", "embed"), "PBXCopyFilesBuildPhase", buildActionMask="2147483647", dstPath='""',
            dstSubfolderSpec="13", files=[buildfile("USafe", EXT_PRODUCT, settings={"ATTRIBUTES": ["RemoveHeadersOnCopy"]})],
            name="Embed Foundation Extensions", runOnlyForDeploymentPostprocessing="0")
app_settings = {**COMMON_TARGET,
    "ASSETCATALOG_COMPILER_APPICON_NAME": "AppIcon",
    "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME": "AccentColor",
    "CODE_SIGN_ENTITLEMENTS": "USafe/USafe.entitlements",
    "ENABLE_PREVIEWS": "YES",
    "INFOPLIST_FILE": "USafe/Info.plist",
    "INFOPLIST_KEY_UIApplicationSceneManifest_Generation": "YES",
    "INFOPLIST_KEY_UIApplicationSupportsIndirectInputEvents": "YES",
    "INFOPLIST_KEY_UILaunchScreen_Generation": "YES",
    "INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad": "UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight",
    "INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone": "UIInterfaceOrientationPortrait",
    "LD_RUNPATH_SEARCH_PATHS": ["$(inherited)", "@executable_path/Frameworks"],
    "PRODUCT_BUNDLE_IDENTIFIER": "$(APP_BUNDLE_ID)",
    "PRODUCT_NAME": "$(TARGET_NAME)",
}
APP = add(oid("target", "USafe"), "PBXNativeTarget",
          buildConfigurationList=config_list("USafe", app_settings, app_settings),
          buildPhases=[sources_phase("USafe", ["USafe", "Shared"]), frameworks_phase("USafe", app_dep),
                       resources_phase("USafe", [groups["USafe"]["Assets.xcassets"], groups["USafe"]["PrivacyInfo.xcprivacy"], *LOC]), embed],
          buildRules=[], dependencies=[tdep], name="USafe", packageProductDependencies=[app_dep],
          productName="USafe", productReference=APP_PRODUCT, productType="com.apple.product-type.application")

# --- Thiết lập cấp project ---
proj_common = {
    "ALWAYS_SEARCH_USER_PATHS": "NO", "ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS": "YES",
    "CLANG_ENABLE_MODULES": "YES", "CLANG_ENABLE_OBJC_ARC": "YES", "COPY_PHASE_STRIP": "NO",
    "ENABLE_STRICT_OBJC_MSGSEND": "YES", "ENABLE_USER_SCRIPT_SANDBOXING": "YES", "GCC_C_LANGUAGE_STANDARD": "gnu17",
    "IPHONEOS_DEPLOYMENT_TARGET": "17.0", "LOCALIZATION_PREFERS_STRING_CATALOGS": "YES", "SDKROOT": "iphoneos",
}
proj_debug = {**proj_common, "DEBUG_INFORMATION_FORMAT": "dwarf", "ENABLE_TESTABILITY": "YES", "GCC_DYNAMIC_NO_PIC": "NO",
              "GCC_OPTIMIZATION_LEVEL": "0", "GCC_PREPROCESSOR_DEFINITIONS": ["DEBUG=1", "$(inherited)"],
              "MTL_ENABLE_DEBUG_INFO": "INCLUDE_SOURCE", "ONLY_ACTIVE_ARCH": "YES",
              "SWIFT_ACTIVE_COMPILATION_CONDITIONS": "DEBUG $(inherited)", "SWIFT_OPTIMIZATION_LEVEL": "-Onone"}
proj_release = {**proj_common, "DEBUG_INFORMATION_FORMAT": "dwarf-with-dsym", "ENABLE_NS_ASSERTIONS": "NO",
                "MTL_ENABLE_DEBUG_INFO": "NO", "SWIFT_COMPILATION_MODE": "wholemodule", "VALIDATE_PRODUCT": "YES"}

add(PROJECT, "PBXProject",
    attributes={"BuildIndependentTargetsInParallel": "1", "LastSwiftUpdateCheck": "1500", "LastUpgradeCheck": "1500",
                "TargetAttributes": {APP: {"CreatedOnToolsVersion": "15.0"}, EXT: {"CreatedOnToolsVersion": "15.0"}}},
    buildConfigurationList=config_list("project", proj_debug, proj_release, base=config_ref),
    compatibilityVersion='"Xcode 14.0"', developmentRegion="en", hasScannedForEncodings="0",
    knownRegions=["en", "vi", "Base"], mainGroup=g_main, packageReferences=[PKG], productRefGroup=g_products,
    projectDirPath='""', projectRoot='""', targets=[APP, EXT])

# --- Ghi ra định dạng plist của Xcode ---
SAFE = re.compile(r"^[A-Za-z0-9_$/.]+$")
def q(v):
    if v.startswith('"') and v.endswith('"') and len(v) >= 2:
        return v
    if SAFE.match(v) and not v.startswith("$("):
        return v
    return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'

def ser(v, ind):
    pad = "\t" * ind
    if isinstance(v, dict):
        inner = "".join(f"{pad}\t{q(k)} = {ser(x, ind + 1)};\n" for k, x in sorted(v.items(), key=lambda kv: (kv[0] != "isa", kv[0])))
        return "{\n" + inner + pad + "}"
    if isinstance(v, list):
        return "(\n" + "".join(f"{pad}\t{ser(x, ind + 1)},\n" for x in v) + pad + ")"
    return q(str(v))

out = ["// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 60;\n\tobjects = {\n"]
by_isa = {}
for k, o in objects.items():
    by_isa.setdefault(o["isa"], []).append(k)
for isa in sorted(by_isa):
    out.append(f"\n/* Begin {isa} section */\n")
    for k in sorted(by_isa[isa]):
        out.append(f"\t\t{k} = {ser(objects[k], 2)};\n")
    out.append(f"/* End {isa} section */\n")
out.append(f"\t}};\n\trootObject = {PROJECT};\n}}\n")

dest = os.path.join(ROOT, "USafe.xcodeproj")
os.makedirs(dest, exist_ok=True)
with open(os.path.join(dest, "project.pbxproj"), "w", encoding="utf-8") as f:
    f.write("".join(out))
print("Đã ghi", os.path.join(dest, "project.pbxproj"), "-", len(objects), "đối tượng")

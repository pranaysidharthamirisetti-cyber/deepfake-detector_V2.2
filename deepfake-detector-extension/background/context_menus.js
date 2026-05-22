// context_menus.js – registers right-click menu items

export function createContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'deepfake-detector-root',
      title: '🧠 Deepfake Detector',
      contexts: ['image', 'video', 'page']
    });

    chrome.contextMenus.create({
      id: 'analyze-image',
      parentId: 'deepfake-detector-root',
      title: '🔍 Analyze this Image',
      contexts: ['image']
    });

    chrome.contextMenus.create({
      id: 'analyze-video',
      parentId: 'deepfake-detector-root',
      title: '🎥 Analyze this Video',
      contexts: ['video']
    });

    chrome.contextMenus.create({
      id: 'sep1',
      parentId: 'deepfake-detector-root',
      type: 'separator',
      contexts: ['image', 'video', 'page']
    });

    chrome.contextMenus.create({
      id: 'scan-all-images',
      parentId: 'deepfake-detector-root',
      title: '🌐 Scan All Images on Page',
      contexts: ['page']
    });
  });
}

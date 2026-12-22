// Studio Blocks panel — the host half.
//
// The canvas is served by an intercept that echoes every host command back
// to the parent, so the commands Studio sends are read from there; the
// bridge's replies are posted from the parent, as the other studio specs do.
// Block models and variants are stubbed, PVL's render of a dropped block is
// stubbed, and every view PUT is answered here, so nothing is written to the
// instance.
import { v4 as uuidv4 } from "uuid";

describe("Studio Blocks", () => {
  const BLOCK_MODEL_ZUID = "6-e2e0b10c-k5tud1";
  const BLOCK_NAME = "e2e_studio_block";
  const BLOCK_LABEL = `E2E Studio Block ${uuidv4()}`;
  const VARIANT_ZUID = "7-e2e0b10c-v4r1an";
  const VARIANT_LABEL = "E2E Variant One";
  const PARSLEY = `{{ block('/-/block/${BLOCK_NAME}.html?variant=${VARIANT_ZUID}') }}`;
  const LAYOUT_SOURCE =
    '<div data-layout-id="1">One</div>\n<div data-layout-id="2">Two</div>';
  const RENDERED_BLOCK = '<section class="e2e-block">Rendered block</section>';
  const BLOCK_CAPABILITIES = ["history", "blockInsert"];
  const PREVIEW_CAPABILITIES = ["history", "blockInsert", "blockPreview"];

  let studioPath = "/";
  let modelZUID = "";
  let viewZUID = "";
  let seededPage = null;

  before(() => {
    cy.task("seed:content", "fixtures/studio.json").then(
      ({ model, items, view }) => {
        viewZUID = view?.ZUID || "";
        expect(viewZUID, "seeded view").to.match(/^11-/);
        modelZUID = model.ZUID;
        studioPath = `/${items[0].web.pathPart}`;
        seededPage = items[0];
      }
    );
  });

  after(() => {
    if (modelZUID) cy.deleteModel(modelZUID);
  });

  // The search index is eventually consistent; a page seeded moments ago can
  // be missing from Studio's one path search. Fill it in only when empty.
  const indexSeededPage = () =>
    cy.intercept(
      { method: "GET", url: "**/search/items**", query: { field: "path" } },
      (req) =>
        req.continue((res) => {
          const data = res.body?.data;
          const isSeeded =
            seededPage &&
            req.query.q.replace(/^\/|\/$/g, "") === seededPage.web.pathPart;
          if (isSeeded && Array.isArray(data) && data.length === 0) {
            data.push(seededPage);
          }
        })
    );

  // One block model on top of the instance's own, and its variants.
  const stubBlocks = () => {
    cy.intercept(
      { method: "GET", url: /\/v1\/content\/models(\?.*)?$/ },
      (req) =>
        req.continue((res) => {
          if (!Array.isArray(res.body?.data)) return;
          res.body.data.push({
            ZUID: BLOCK_MODEL_ZUID,
            name: BLOCK_NAME,
            label: BLOCK_LABEL,
            type: "block",
          });
        })
    );
    cy.intercept(
      { method: "GET", url: `**/content/models/${BLOCK_MODEL_ZUID}/items**` },
      {
        body: {
          data: [
            {
              meta: { ZUID: VARIANT_ZUID, contentModelZUID: BLOCK_MODEL_ZUID },
              web: { metaTitle: VARIANT_LABEL },
              data: {},
            },
          ],
        },
      }
    );
  };

  // PVL's render of the dropped block. The preflight is stubbed too, so the
  // spec does not depend on how the preview host answers CORS.
  const PVL = /\/-\/pvl\//;
  const stubPvl = (response) => {
    cy.intercept({ method: "OPTIONS", url: PVL }, (req) =>
      req.reply({
        statusCode: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "POST, GET, OPTIONS",
          "access-control-allow-headers": "authorization",
        },
      })
    ).as("pvlPreflight");
    cy.intercept({ method: "POST", url: PVL }, (req) =>
      req.reply({
        headers: { "access-control-allow-origin": "*" },
        ...response,
      })
    ).as("pvl");
  };

  const HOST_COMMAND = "E2E_HOST_COMMAND";
  const serveEchoCanvas = () =>
    cy
      .intercept(
        { method: "GET", url: /[?&]studio=bridge/ },
        {
          headers: { "content-type": "text/html" },
          body:
            "<!doctype html><html><body><p>canvas</p><script>" +
            "window.addEventListener('message',function(e){" +
            "var d=e.data;if(!d||d.source!=='zesty-studio-host')return;" +
            "parent.postMessage({source:'studio-bridge',message:{type:'" +
            HOST_COMMAND +
            "',payload:d.message.payload}},'*');});" +
            "</script></body></html>",
        }
      )
      .as("echoCanvas");

  // Records the echoed commands, and answers each historyRestore as the
  // bridge would: restored, or refused while `__failRestores` is set.
  const recordHostCommands = () =>
    cy.window().then((win) => {
      win.__hostCommands = [];
      win.addEventListener("message", (evt) => {
        if (evt.data?.message?.type !== HOST_COMMAND) return;
        const command = evt.data.message.payload;
        win.__hostCommands.push(command);
        if (command.action !== "historyRestore") return;
        win.postMessage(
          {
            source: "studio-bridge",
            message: {
              type: "HISTORY_RESTORED",
              stepId: command.stepId,
              direction: command.direction,
              codeIds: [],
              ok: !win.__failRestores,
              ...(win.__failRestores ? { reason: "step-not-found" } : {}),
            },
          },
          "*"
        );
      });
    });

  // Queries only, so a following .should retries the whole read.
  const hostCommands = (action) =>
    cy
      .window()
      .its("__hostCommands")
      .invoke("filter", (cmd) => cmd.action === action);

  const postBridgeMessage = (message) =>
    cy.window().then(
      (win) =>
        new Cypress.Promise((resolve) => {
          win.requestAnimationFrame(() => {
            win.requestAnimationFrame(() => {
              win.postMessage({ source: "studio-bridge", message }, "*");
              resolve();
            });
          });
        })
    );

  // Delivered before the next command runs, unlike postMessage.
  const dispatchBridgeMessage = (message) =>
    cy.window().then((win) =>
      win.dispatchEvent(
        new win.MessageEvent("message", {
          data: { source: "studio-bridge", message },
        })
      )
    );

  // Each retry posts BRIDGE_READY again until the host's answer is echoed.
  const bridgeReady = (capabilities) =>
    cy.window().should((win) => {
      win.dispatchEvent(
        new win.MessageEvent("message", {
          data: {
            source: "studio-bridge",
            message: { type: "BRIDGE_READY", capabilities },
          },
        })
      );
      expect(win.__hostCommands.map((cmd) => cmd.action)).to.include(
        "requestLayersTree"
      );
    });

  const LAYERS_TREE = () => [
    {
      id: viewZUID,
      kind: "codeFile",
      tagName: "",
      codeId: viewZUID,
      layoutId: "",
      children: [1, 2].map((n) => ({
        id: `${viewZUID}:${n}`,
        kind: "element",
        tagName: "div",
        codeId: viewZUID,
        layoutId: `${n}`,
        children: [],
      })),
    },
  ];

  const readyWithSource = (capabilities = BLOCK_CAPABILITIES) => {
    bridgeReady(capabilities);
    postBridgeMessage({
      type: "TEMPLATE_SOURCE_MAP",
      templateSourceByCodeId: { [viewZUID]: LAYOUT_SOURCE },
    });
  };

  // Through the left pane's Blocks tab, or the header's Blocks button.
  const openVariants = (via = "StudioLeftPaneTab-blocks") => {
    cy.getBySelector(via).click();
    cy.getBySelector("StudioBlocksPanel").should("exist");
    cy.contains('[data-cy="StudioBlockRow"]', BLOCK_LABEL).click();
    cy.getBySelector("StudioBlocksPanelTitle").should("have.text", BLOCK_LABEL);
    cy.getBySelector("StudioBlockVariantRow").should("have.length", 1);
  };

  // Drags the variant over the canvas and drops it where the bridge said.
  const startBlockDrag = () => {
    const dataTransfer = new DataTransfer();
    cy.getBySelector("StudioBlockVariantRow").trigger("dragstart", {
      dataTransfer,
    });
    return dataTransfer;
  };

  // One dragover over the canvas, its question to the bridge, and the
  // bridge's answer.
  const hoverCanvas = (dataTransfer, target) =>
    hostCommands("blockDropTargetAt")
      .its("length")
      .then((sent) => {
        cy.getBySelector("StudioBlockDropOverlay").trigger("dragover", {
          dataTransfer,
        });
        hostCommands("blockDropTargetAt").should("have.length", sent + 1);
        dispatchBridgeMessage({ type: "BLOCK_DROP_TARGET", target });
      });

  const endBlockDrag = (dataTransfer) => {
    cy.getBySelector("StudioBlockDropOverlay").trigger("drop", {
      dataTransfer,
    });
    cy.getBySelector("StudioBlockVariantRow").trigger("dragend", {
      dataTransfer,
    });
  };

  const dropOnCanvas = (target) => {
    const dataTransfer = startBlockDrag();
    hoverCanvas(dataTransfer, target);
    endBlockDrag(dataTransfer);
  };

  // The bridge's answer to the one placeholder posted; yields that command.
  const answerPlaceholder = (ok) =>
    hostCommands("insertBlockPlaceholder")
      .should("have.length", 1)
      .its(0)
      .then((cmd) =>
        postBridgeMessage({
          type: "BLOCK_PLACEHOLDER_RESULT",
          placeholderId: cmd.placeholderId,
          ok,
        }).then(() => cmd)
      );

  // The last setPreviewLock posted, retried until it matches.
  const expectPreviewLock = (locked) =>
    hostCommands("setPreviewLock").should((cmds) => {
      expect(cmds[cmds.length - 1]).to.include({ locked });
    });

  const showLayers = () => {
    cy.getBySelector("StudioLeftPaneTab-layers").click();
    cy.getBySelector("StudioLayersPanel").should("exist");
  };

  // Drags one Layers row onto another's lower edge.
  const dragLayersRow = (fromLayoutId, toLayoutId) => {
    const dataTransfer = new DataTransfer();
    const row = (layoutId) =>
      `[data-cy="StudioLayersRow"][data-node-id="${viewZUID}:${layoutId}"]`;
    cy.get(row(fromLayoutId)).trigger("dragstart", { dataTransfer });
    cy.get(row(toLayoutId)).trigger("dragover", "bottom", { dataTransfer });
    cy.get(row(toLayoutId)).trigger("drop", "bottom", { dataTransfer });
    cy.get(row(fromLayoutId)).trigger("dragend", { dataTransfer });
  };

  // Drags one Layers row over another and lets go outside it: the panel
  // checks the drop, nothing moves.
  const hoverLayersRow = (fromLayoutId, toLayoutId) => {
    const dataTransfer = new DataTransfer();
    const row = (layoutId) =>
      `[data-cy="StudioLayersRow"][data-node-id="${viewZUID}:${layoutId}"]`;
    cy.get(row(fromLayoutId)).trigger("dragstart", { dataTransfer });
    cy.get(row(toLayoutId)).trigger("dragover", "bottom", { dataTransfer });
    cy.get(row(fromLayoutId)).trigger("dragend", { dataTransfer });
  };

  // What the canvas reports after moving Two above One.
  const swapOneAndTwo = () => ({
    type: "REORDER_OUTPUT",
    regions: [
      {
        codeId: viewZUID,
        selector: "[data-layout-id]",
        orderedLayoutIds: ["2", "1"],
        layoutStructure: [
          { layoutId: "2", parentLayoutId: null },
          { layoutId: "1", parentLayoutId: null },
        ],
        outputHtml:
          '<div data-layout-id="2">Two</div><div data-layout-id="1">One</div>',
      },
    ],
    primaryCodeId: viewZUID,
    selectedLayoutId: "2",
    selectedLayoutBreadcrumb: [{ layoutId: "2", label: "div" }],
    selector: "[data-layout-id]",
  });

  // What a save would write for the seeded view, answered here.
  const interceptViewSave = () =>
    cy
      .intercept("PUT", `**/web/views/${viewZUID}`, (req) =>
        req.reply({ statusCode: 200, body: { data: { ...req.body } } })
      )
      .as("updateWebView");

  const savedLayoutCode = () => {
    interceptViewSave();
    cy.getBySelector("StudioLayoutSaveChangesButton").click();
    cy.getBySelector("StudioSaveAllButton").click();
    return cy.wait("@updateWebView").its("request.body.code");
  };

  beforeEach(() => {
    cy.stubStaffUser();
    indexSeededPage();
    stubBlocks();
    serveEchoCanvas();
    cy.waitOn("/v1/content/models**", () => {
      cy.visit(`/studio?path=${studioPath}`);
    });
    cy.getBySelector("StudioHeader").should("exist");
    recordHostCommands();
  });

  it("shows the Blocks button only in layout modes on a bridge that can place blocks", () => {
    bridgeReady([]);
    cy.getBySelector("StudioBlocksButton").should("not.exist");

    bridgeReady(["history", "blockInsert"]);
    cy.getBySelector("StudioBlocksButton").should("exist");

    cy.getBySelector("StudioModeToggleOption-content").click();
    cy.getBySelector("StudioBlocksButton").should("not.exist");

    cy.getBySelector("StudioModeToggleOption-layout").click();
    cy.getBySelector("StudioBlocksButton").should("exist");

    cy.getBySelector("StudioModeToggleOption-full").click();
    cy.getBySelector("StudioBlocksButton").should("exist");
  });

  it("lists block models, then a block's variants, and goes back", () => {
    bridgeReady(BLOCK_CAPABILITIES);
    openVariants("StudioBlocksButton");
    cy.getBySelector("StudioBlockVariantRow").should("contain", VARIANT_LABEL);

    cy.getBySelector("StudioBlocksBack").click();
    cy.getBySelector("StudioBlockVariantRow").should("not.exist");
    cy.contains('[data-cy="StudioBlockRow"]', BLOCK_LABEL).should("exist");

    // The tabs and the header button switch the left pane.
    cy.getBySelector("StudioLeftPaneTab-layers").click();
    cy.getBySelector("StudioBlocksPanel").should("not.exist");
    cy.getBySelector("StudioLayersPanel").should("exist");
    cy.getBySelector("StudioBlocksButton")
      .should("have.attr", "aria-pressed", "false")
      .click();
    cy.getBySelector("StudioBlocksPanel").should("exist");
    cy.getBySelector("StudioBlocksButton")
      .should("have.attr", "aria-pressed", "true")
      .click();
    cy.getBySelector("StudioLayersPanel").should("exist");

    // Not in content mode: no tabs, Layers only.
    cy.getBySelector("StudioModeToggleOption-content").click();
    cy.getBySelector("StudioLeftPaneTab-blocks").should("not.exist");
  });

  it("drops a variant on the canvas and saves its block include beside the target", () => {
    readyWithSource();
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "before" });

    hostCommands("insertBlockPlaceholder")
      .should("have.length", 1)
      .its(0)
      .should((cmd) => {
        expect(cmd).to.include({
          codeId: viewZUID,
          layoutId: "2",
          position: "before",
          blockName: BLOCK_LABEL,
          variantName: VARIANT_LABEL,
        });
        expect(cmd.placeholderId).to.be.a("string").and.not.be.empty;
      });
    cy.getBySelector("StudioBlockSaveSnackbar").should("be.visible");
    cy.getBySelector("StudioBlockCancelButton").should("be.visible");

    interceptViewSave();
    cy.getBySelector("StudioBlockSaveButton").click();
    cy.wait("@updateWebView")
      .its("request.body.code")
      .should("eq", `<div>One</div>\n${PARSLEY}\n<div>Two</div>`);
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
  });

  it("drops by the bridge's latest answer: a target, then nowhere, drops nothing", () => {
    readyWithSource();
    openVariants();
    const dataTransfer = startBlockDrag();
    hoverCanvas(dataTransfer, {
      codeId: viewZUID,
      layoutId: "2",
      position: "before",
    });
    hoverCanvas(dataTransfer, null);
    endBlockDrag(dataTransfer);

    hostCommands("clearBlockDropTarget").should("have.length.at.least", 1);
    hostCommands("insertBlockPlaceholder").should("have.length", 0);
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
    cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
  });

  it("waits for an answer still on its way when the drop lands", () => {
    readyWithSource();
    openVariants();
    const dataTransfer = startBlockDrag();
    cy.getBySelector("StudioBlockDropOverlay").trigger("dragover", {
      dataTransfer,
    });
    hostCommands("blockDropTargetAt").should("have.length", 1);
    // The drop first, then the answer 50 ms later.
    cy.getBySelector("StudioBlockDropOverlay").then(($overlay) => {
      const win = $overlay[0].ownerDocument.defaultView;
      $overlay[0].dispatchEvent(
        new win.DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: new win.DataTransfer(),
        })
      );
      win.setTimeout(() => {
        win.dispatchEvent(
          new win.MessageEvent("message", {
            data: {
              source: "studio-bridge",
              message: {
                type: "BLOCK_DROP_TARGET",
                target: { codeId: viewZUID, layoutId: "2", position: "after" },
              },
            },
          })
        );
      }, 50);
    });

    hostCommands("insertBlockPlaceholder")
      .should("have.length", 1)
      .its(0)
      .should("include", { layoutId: "2", position: "after" });
    savedLayoutCode().should(
      "eq",
      `<div>One</div>\n<div>Two</div>\n${PARSLEY}`
    );
  });

  it("undoes and redoes the insert, and its lock and prompt with it", () => {
    readyWithSource();
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "after" });
    answerPlaceholder(true);
    cy.getBySelector("StudioLayoutSaveBar").should("exist");
    expectPreviewLock(true);

    cy.getBySelector("StudioUndoButton").click();
    cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
    expectPreviewLock(false);

    cy.getBySelector("StudioRedoButton").click();
    cy.getBySelector("StudioLayoutSaveBar").should("exist");
    cy.getBySelector("StudioBlockSaveSnackbar").should("be.visible");
    expectPreviewLock(true);
    // The include copies the indentation in front of the element it follows.
    savedLayoutCode().should(
      "eq",
      `<div>One</div>\n<div>Two</div>\n${PARSLEY}`
    );
  });

  it("takes the insert back when the canvas refuses the placeholder", () => {
    readyWithSource();
    // Something else is staged, so the save still has a body to read.
    postBridgeMessage({
      type: "LAYOUT_CONTENT_UPDATE",
      codeId: viewZUID,
      layoutId: "2",
      innerHtml: "Two edited",
    });
    cy.getBySelector("StudioLayoutSaveBar").should("exist");
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "1", position: "after" });
    cy.getBySelector("StudioBlockSaveSnackbar").should("be.visible");

    hostCommands("insertBlockPlaceholder")
      .should("have.length", 1)
      .its(0)
      .then((cmd) =>
        postBridgeMessage({
          type: "BLOCK_PLACEHOLDER_RESULT",
          placeholderId: cmd.placeholderId,
          ok: false,
        })
      );
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
    // Discarded, not undone: the canvas has nothing to restore, and there is
    // nothing to redo.
    hostCommands("historyDrop").should((drops) => {
      expect(drops.some((drop) => drop.discard === true)).to.eq(true);
    });
    hostCommands("historyRestore").should("have.length", 0);
    cy.getBySelector("StudioRedoButton").should("be.disabled");

    savedLayoutCode().then((code) => {
      expect(code).not.to.include("block(");
      expect(code).to.eq("<div>One</div>\n<div>Two edited</div>");
    });
  });

  it("keeps the include where it was dropped after a pending reorder", () => {
    readyWithSource();
    postBridgeMessage(swapOneAndTwo());
    cy.getBySelector("StudioLayoutSaveBar").should("exist");
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "1", position: "before" });
    hostCommands("insertBlockPlaceholder").should("have.length", 1);

    savedLayoutCode().should(
      "match",
      /^\s*<div>Two<\/div>\s*\{\{ block\('[^']+'\) \}\}\s*<div>One<\/div>\s*$/
    );
  });

  it("locks the Layers panel while a dropped block waits, and Cancel releases it", () => {
    readyWithSource();
    postBridgeMessage({ type: "LAYERS_TREE", tree: LAYERS_TREE() });
    // Allowed before the insert.
    dragLayersRow("1", "2");
    hostCommands("moveLayoutElement").should("have.length", 1);

    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "before" });
    answerPlaceholder(true);
    showLayers();
    cy.getBySelector("StudioLayersPanel").should(
      "have.attr",
      "aria-disabled",
      "true"
    );

    cy.getBySelector("StudioBlockCancelButton").click();
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
    cy.getBySelector("StudioLayersPanel").should(
      "not.have.attr",
      "aria-disabled"
    );
    dragLayersRow("1", "2");
    hostCommands("moveLayoutElement").should("have.length", 2);
  });

  it("releases the reorder lock once the insert is saved", () => {
    readyWithSource();
    postBridgeMessage({ type: "LAYERS_TREE", tree: LAYERS_TREE() });
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "after" });
    cy.get("@echoCanvas.all").then((loads) => {
      cy.wrap(loads.length).as("canvasLoads");
    });
    savedLayoutCode().should(
      "eq",
      `<div>One</div>\n<div>Two</div>\n${PARSLEY}`
    );
    cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
    // The save reloads the canvas, which comes back with the saved file.
    cy.get("@canvasLoads").then((before) => {
      cy.get("@echoCanvas.all").should("have.length", before + 1);
    });
    bridgeReady(BLOCK_CAPABILITIES);
    postBridgeMessage({
      type: "TEMPLATE_SOURCE_MAP",
      templateSourceByCodeId: { [viewZUID]: `${LAYOUT_SOURCE}\n${PARSLEY}` },
    });
    postBridgeMessage({ type: "LAYERS_TREE", tree: LAYERS_TREE() });

    // A later edit stages the region again, saved include and all.
    postBridgeMessage({
      type: "LAYOUT_CONTENT_UPDATE",
      codeId: viewZUID,
      layoutId: "1",
      innerHtml: "One edited",
    });
    cy.getBySelector("StudioLayoutSaveBar").should("exist");
    showLayers();
    cy.get(`[data-cy="StudioLayersRow"][data-node-id="${viewZUID}:1"]`).should(
      "have.attr",
      "draggable",
      "true"
    );
    dragLayersRow("1", "2");
    hostCommands("moveLayoutElement").should("have.length", 1);
  });

  it("renders the dropped block with PVL into its placeholder behind Save and Cancel", () => {
    stubPvl({ statusCode: 200, body: RENDERED_BLOCK });
    readyWithSource(PREVIEW_CAPABILITIES);
    hostCommands("injectCss").should((cmds) => {
      expect(cmds.some((cmd) => cmd.css.includes("Rendering preview"))).to.eq(
        true
      );
    });
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "before" });
    cy.getBySelector("StudioBlockSaveSnackbar").should("be.visible");
    cy.getBySelector("StudioBlockSaveButton").should("be.visible");
    cy.getBySelector("StudioBlockCancelButton").should("be.enabled");

    answerPlaceholder(true).then((placeholder) => {
      expectPreviewLock(true);
      cy.wait("@pvl").then(({ request }) => {
        expect(request.url).to.match(
          /^https:\/\/[^/]+\/-\/pvl\/\?studio=bridge$/
        );
        expect(request.body).to.contain('name="parsley"');
        expect(request.body).to.contain(PARSLEY);
        expect(request.body).to.contain('name="zuid"');
        expect(request.body).to.contain(seededPage.meta.ZUID);
      });
      hostCommands("fillBlockPlaceholder")
        .should("have.length", 1)
        .its(0)
        .should((fill) => {
          expect(fill).to.include({
            placeholderId: placeholder.placeholderId,
            html: RENDERED_BLOCK,
          });
          expect(fill.requestId).to.be.a("number");
        });
    });
    // One block at a time: the next waits for Save or Cancel.
    cy.getBySelector("StudioBlockVariantRow").should(
      "not.have.attr",
      "draggable"
    );
    cy.getBySelector("StudioBlockDropOverlay").should("not.exist");
    // Nor can the AI be asked: a reply would stage over the block.
    cy.getBySelector("StudioAIButton").click();
    cy.get('[data-cy="AIDrawerComposer"] textarea')
      .first()
      .should("be.disabled")
      .and(
        "have.attr",
        "placeholder",
        "Save or cancel the dropped block to ask the AI"
      );
  });

  it("cancels the dropped block without saving and takes it off the canvas", () => {
    stubPvl({ statusCode: 200, body: RENDERED_BLOCK });
    interceptViewSave();
    readyWithSource(PREVIEW_CAPABILITIES);
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "before" });
    answerPlaceholder(true);
    hostCommands("fillBlockPlaceholder").should("have.length", 1);

    cy.getBySelector("StudioBlockCancelButton").click();
    // The block's step is undone: the canvas restores the region without the
    // placeholder, and the lock goes.
    hostCommands("historyRestore")
      .should("have.length", 1)
      .its(0)
      .should("include", { direction: "undo" });
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
    cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
    expectPreviewLock(false);
    cy.getBySelector("StudioBlockVariantRow").should(
      "have.attr",
      "draggable",
      "true"
    );
    cy.get("@updateWebView.all").should("have.length", 0);
  });

  it("saves the dropped block from the prompt", () => {
    stubPvl({ statusCode: 200, body: RENDERED_BLOCK });
    readyWithSource(PREVIEW_CAPABILITIES);
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "1", position: "after" });
    answerPlaceholder(true);
    hostCommands("fillBlockPlaceholder").should("have.length", 1);

    interceptViewSave();
    cy.getBySelector("StudioBlockSaveButton").click();
    cy.wait("@updateWebView")
      .its("request.body.code")
      .should("eq", `<div>One</div>\n${PARSLEY}\n<div>Two</div>`);
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
  });

  it("says the preview is unavailable when PVL cannot render the block", () => {
    stubPvl({ statusCode: 400, body: "Parsley error" });
    readyWithSource(PREVIEW_CAPABILITIES);
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "before" });
    answerPlaceholder(true).then((placeholder) => {
      cy.wait("@pvl");
      hostCommands("injectCss").should((cmds) => {
        const marked = cmds.filter(
          (cmd) =>
            cmd.css.includes(placeholder.placeholderId) &&
            cmd.css.includes("Preview unavailable")
        );
        expect(marked).to.have.length(1);
      });
    });
    hostCommands("fillBlockPlaceholder").should("have.length", 0);
    // Still waiting on a decision.
    cy.getBySelector("StudioBlockSaveSnackbar").should("be.visible");
    cy.getBySelector("StudioBlockCancelButton").should("be.enabled");
  });

  it("shows the same render again on redo without asking PVL twice", () => {
    stubPvl({ statusCode: 200, body: RENDERED_BLOCK });
    readyWithSource(PREVIEW_CAPABILITIES);
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "after" });
    answerPlaceholder(true);
    hostCommands("fillBlockPlaceholder").should("have.length", 1);

    cy.getBySelector("StudioUndoButton").click();
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
    cy.getBySelector("StudioRedoButton").click();
    cy.getBySelector("StudioBlockSaveSnackbar").should("be.visible");
    expectPreviewLock(true);
    hostCommands("fillBlockPlaceholder").should((fills) => {
      expect(fills).to.have.length(2);
      expect(fills[1].placeholderId).to.eq(fills[0].placeholderId);
      expect(fills[0].html).to.eq(RENDERED_BLOCK);
      expect(fills[1].html).to.eq(RENDERED_BLOCK);
    });
    cy.get("@pvl.all").should("have.length", 1);
  });

  it("keeps the canvas locked when Cancel's restore fails, then cancels by reloading", () => {
    interceptViewSave();
    readyWithSource();
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "after" });
    answerPlaceholder(true);
    expectPreviewLock(true);

    cy.window().then((win) => {
      win.__failRestores = true;
    });
    hostCommands("setPreviewLock")
      .its("length")
      .then((locksBefore) => {
        cy.getBySelector("StudioBlockCancelButton").click();
        hostCommands("historyRestore").should("have.length", 1);
        // The failed restore resets the history and posts the lock again:
        // still locked, because the block still waits.
        hostCommands("setPreviewLock").should((cmds) => {
          expect(cmds).to.have.length(locksBefore + 1);
          expect(cmds[locksBefore]).to.include({ locked: true });
        });
      });
    cy.getBySelector("StudioBlockSaveSnackbar").should("be.visible");

    // The block's step went with the history: Cancel now puts the source
    // back and reloads the canvas, without saving.
    cy.get("@echoCanvas.all")
      .its("length")
      .then((loads) => {
        cy.getBySelector("StudioBlockCancelButton")
          .should("be.enabled")
          .click();
        cy.get("@echoCanvas.all").should("have.length", loads + 1);
      });
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
    cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
    cy.get("@updateWebView.all").should("have.length", 0);
  });

  it("places a staged block again after a reload that is not a save, and keeps it where it was dropped", () => {
    stubPvl({ statusCode: 200, body: RENDERED_BLOCK });
    readyWithSource(PREVIEW_CAPABILITIES);
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "before" });
    answerPlaceholder(true).then((placeholder) => {
      hostCommands("fillBlockPlaceholder").should("have.length", 1);

      // A fresh canvas, as after the side panel's item save: no placeholder,
      // unlocked, and the block still staged. It is locked at once.
      hostCommands("setPreviewLock")
        .its("length")
        .then((locksBefore) => {
          bridgeReady(PREVIEW_CAPABILITIES);
          hostCommands("setPreviewLock").should((cmds) => {
            expect(cmds.length).to.be.at.least(locksBefore + 1);
            expect(cmds[locksBefore]).to.include({ locked: true });
          });
        });
      cy.getBySelector("StudioBlockSaveSnackbar").should("be.visible");
      postBridgeMessage({
        type: "TEMPLATE_SOURCE_MAP",
        templateSourceByCodeId: { [viewZUID]: LAYOUT_SOURCE },
      });
      hostCommands("insertBlockPlaceholder")
        .should("have.length", 2)
        .its(1)
        .should("include", {
          placeholderId: placeholder.placeholderId,
          codeId: viewZUID,
          layoutId: "2",
          position: "before",
          blockName: BLOCK_LABEL,
          variantName: VARIANT_LABEL,
        });
      postBridgeMessage({
        type: "BLOCK_PLACEHOLDER_RESULT",
        placeholderId: placeholder.placeholderId,
        ok: true,
      });
      expectPreviewLock(true);
      hostCommands("fillBlockPlaceholder")
        .should("have.length", 2)
        .its(1)
        .should("include", {
          placeholderId: placeholder.placeholderId,
          html: RENDERED_BLOCK,
        });
    });
    cy.get("@pvl.all").should("have.length", 1);

    // A reorder the canvas reports anyway is not staged, and the canvas is
    // reloaded to match the source.
    cy.get("@echoCanvas.all")
      .its("length")
      .then((loads) => {
        postBridgeMessage(swapOneAndTwo());
        cy.get("@echoCanvas.all").should("have.length", loads + 1);
      });

    interceptViewSave();
    cy.getBySelector("StudioBlockSaveButton").should("be.enabled").click();
    cy.wait("@updateWebView")
      .its("request.body.code")
      .should("eq", `<div>One</div>\n${PARSLEY}\n<div>Two</div>`);
  });

  // Drops before Two, answers the placeholder, and reloads the canvas: the
  // block still waits, and its step went with the history.
  const dropThenReload = (source = LAYOUT_SOURCE) => {
    readyWithSource();
    if (source !== LAYOUT_SOURCE) {
      postBridgeMessage({
        type: "TEMPLATE_SOURCE_MAP",
        templateSourceByCodeId: { [viewZUID]: source },
      });
    }
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "before" });
    answerPlaceholder(true);
    bridgeReady(BLOCK_CAPABILITIES);
  };

  it("cancels only the block, keeping an edit made after the drop, once the history is gone", () => {
    readyWithSource();
    openVariants();
    dropOnCanvas({ codeId: viewZUID, layoutId: "2", position: "before" });
    answerPlaceholder(true);
    postBridgeMessage({
      type: "LAYOUT_CONTENT_UPDATE",
      codeId: viewZUID,
      layoutId: "1",
      innerHtml: "One edited",
    });
    // Undoing the edit fails, which resets the history.
    cy.window().then((win) => {
      win.__failRestores = true;
    });
    cy.getBySelector("StudioUndoButton").click();
    hostCommands("historyRestore").should("have.length", 1);
    cy.window().then((win) => {
      win.__failRestores = false;
    });

    cy.getBySelector("StudioBlockCancelButton").should("be.enabled").click();
    cy.getBySelector("StudioBlockSaveSnackbar").should("not.exist");
    savedLayoutCode().should("eq", "<div>One edited</div>\n<div>Two</div>");
  });

  it("keeps Cancel off and says why when the block cannot be told apart", () => {
    // The same include already sits before Three, padded the same way.
    dropThenReload(
      `${LAYOUT_SOURCE}\n${PARSLEY}\n<div data-layout-id="3">Three</div>`
    );
    postBridgeMessage({
      type: "LAYOUT_CONTENT_UPDATE",
      codeId: viewZUID,
      layoutId: "1",
      innerHtml: "One edited",
    });
    cy.getBySelector("StudioBlockSaveSnackbar").should(
      "contain",
      "Cancel can no longer tell it apart"
    );
    cy.getBySelector("StudioBlockCancelButton").should("be.disabled");
    cy.getBySelector("StudioBlockSaveButton").should("be.enabled");
  });

  it("says the block is not shown when a reloaded canvas will not place it", () => {
    dropThenReload();
    postBridgeMessage({
      type: "TEMPLATE_SOURCE_MAP",
      templateSourceByCodeId: { [viewZUID]: LAYOUT_SOURCE },
    });
    hostCommands("insertBlockPlaceholder")
      .should("have.length", 2)
      .its(1)
      .then((cmd) =>
        postBridgeMessage({
          type: "BLOCK_PLACEHOLDER_RESULT",
          placeholderId: cmd.placeholderId,
          ok: false,
        })
      );
    cy.getBySelector("StudioBlockSaveSnackbar").should(
      "contain",
      "isn't shown on this page"
    );
    expectPreviewLock(true);
    // Still staged: the refusal of a second placement takes nothing back.
    cy.getBySelector("StudioLayoutSaveBar").should("exist");
  });
});

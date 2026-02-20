sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/Fragment",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/core/UIComponent",
  "sap/f/LayoutType"
], function (
  Controller, Fragment, JSONModel, MessageToast, MessageBox, Filter, FilterOperator,
  UIComponent, LayoutType
) {
  "use strict";

  /**
   * Build a key object for createKey by introspecting metadata.
   * Maps route args {poId, itemId} to actual key names (case-insensitive).
   */
  function buildKeyFromMeta(oModel, sEntitySet, mArgs) {
    var oMM = oModel.getMetaModel();
    var oES = oMM.getODataEntitySet(sEntitySet);
    var oET = oES && oMM.getODataEntityType(oES.entityType);
    if (!oET) throw new Error("No entity type for " + sEntitySet);

    var aKeyRefs = (oET.key && oET.key.propertyRef) ? oET.key.propertyRef.map(function (r) { return r.name; }) : [];
    var oKey = {};
    aKeyRefs.forEach(function (k) {
      var lower = k.toLowerCase();
      if (lower === "po_id") {
        oKey[k] = decodeURIComponent(mArgs.poId || "");
      } else if (lower === "item_id") {
        oKey[k] = decodeURIComponent(mArgs.itemId || "");
      } else {
        oKey[k] = mArgs[k] || "";
      }
    });
    return oKey;
  }

  return Controller.extend("project1.controller.OrderItemDetails", {

    /* ================== Lifecycle / Routing ================== */

    onInit: function () {
      // Small view-state model if you later need UI flags
      this.getView().setModel(new JSONModel({}), "view");

      var r = UIComponent.getRouterFor(this);
      r.getRoute("OrderItemDetails").attachPatternMatched(this._onRouteMatched, this);
    },

    _onRouteMatched: function (ev) {
      var mArgs = ev.getParameter("arguments");
      var oModel = this.getView().getModel(); // OData V2 default model
      var sSet   = "PurchaseOrderItems";

      oModel.metadataLoaded().then(function () {
        try {
          var oKey = buildKeyFromMeta(oModel, sSet, mArgs);

          // Validate all key parts present
          Object.keys(oKey).forEach(function (k) {
            if (oKey[k] == null || oKey[k] === "") {
              throw new Error("Missing key: " + k);
            }
          });

          var sPath = "/" + oModel.createKey(sSet, oKey);
          // Bind the view to the item element
          this.getView().bindElement({
            path: sPath,
            events: {
              dataReceived: function (e) {
                // eslint-disable-next-line no-console
                // console.log("[OrderItemDetails] bound item:", e.getParameter("data"));
              }
            }
          });
        } catch (e) {
          // eslint-disable-next-line no-console
          console.error("[OrderItemDetails] bind failed:", e);
          MessageBox.error("Unable to bind Item Details. Check keys in metadata.");
        }
      }.bind(this)).catch(function (e) {
        // eslint-disable-next-line no-console
        console.error("[OrderItemDetails] metadata load failed:", e);
        MessageBox.error("Metadata not loaded for OData V2 model.");
      });
    },

    /* ================== Edit Dialog Flow ================== */

    /**
     * Open the "Edit Item" dialog with a local edit model.
     * Reuses fragment project1.view.ItemEdit
     */
    onOpenItemEdit: function () {
      var oCtx = this.getView().getBindingContext();
      if (!oCtx) return;
      var it = oCtx.getObject() || {};

      // Local JSON model for the dialog
      var oEdit = new JSONModel({
        po_id: it.po_id,
        item_id: it.item_id,
        product_id: it.product_id,
        currency: it.currency,
        unit_price: Number(it.unit_price) || 0, // assumed Decimal or numeric
        qty: Number(it.qty) || 0,
        amount: Number(it.amount) || 0
      });
      this.getView().setModel(oEdit, "editItem");

      if (!this._pItemEditDialog) {
        this._pItemEditDialog = Fragment.load({
          name: "project1.view.ItemEdit",
          id: this.getView().getId(), // scope fragment to this view
          controller: this
        }).then(function (oDlg) {
          this.getView().addDependent(oDlg);
          return oDlg;
        }.bind(this));
      }
      this._pItemEditDialog.then(function (oDlg) { oDlg.open(); });
    },

    /**
     * Live change of quantity inside dialog:
     * sanitize to numeric (dot-decimal), recalc amount = qty * unit_price
     */
    onItemQtyLiveChangeInDialog: function (oEvent) {
      var sVal = String(oEvent.getParameter("value") || "").trim();
      // Keep only digits, dot, or minus; remove localized/separator junk
      sVal = sVal.replace(/[^0-9.-]/g, "");
      var nQty = parseFloat(sVal);
      if (!isFinite(nQty) || nQty < 0) nQty = 0;

      var oEdit = this.getView().getModel("editItem");
      var nUnit = Number(oEdit.getProperty("/unit_price")) || 0;
      var nAmt  = +(nQty * nUnit).toFixed(12); // guard against float drift

      oEdit.setProperty("/qty", nQty);
      oEdit.setProperty("/amount", nAmt);
    },

    onItemEditCancel: function () {
      if (this._pItemEditDialog) {
        this._pItemEditDialog.then(function (oDlg) { oDlg.close(); });
      }
    },

    /**
     * Save edited qty/amount to backend with correct decimal scale.
     * Then refresh and adjust header total so mid/begin columns reflect it.
     */
    onItemEditSave: function () {
      var oView  = this.getView();
      var oModel = oView.getModel();
      var oCtx   = oView.getBindingContext();
      if (!oCtx) return;

      var sPath  = oCtx.getPath();
      var oEdit  = oView.getModel("editItem").getData();

      // Normalize numbers
      var nQty   = Number(oEdit.qty);         if (!isFinite(nQty) || nQty < 0) nQty = 0;
      var nUnit  = Number(oEdit.unit_price);  if (!isFinite(nUnit)) nUnit = 0;
      var nAmt   = +(nQty * nUnit).toFixed(12);

      // Format to metadata scale (strings are safest for Edm.Decimal)
      var iQtyScale = this._getDecimalScale("PurchaseOrderItems", "qty");
      var iAmtScale = this._getDecimalScale("PurchaseOrderItems", "amount");
      var sQty = (iQtyScale >= 0) ? nQty.toFixed(iQtyScale) : String(nQty);
      var sAmt = (iAmtScale >= 0) ? nAmt.toFixed(iAmtScale) : String(nAmt);

      var sGroup = "itemEdit";
      oModel.setDeferredGroups([sGroup]);

      oModel.update(sPath, { qty: sQty, amount: sAmt }, {
        groupId: sGroup, merge: true, eTag: "*"
      });

      oView.setBusy(true);
      oModel.submitChanges({
        groupId: sGroup,
        success: function () {
          MessageToast.show("Item saved.");
          this.onItemEditCancel();

          // Pull fresh values
          oModel.refresh(true);

          // Recompute and update header total (if backend doesn't auto-recalc)
          this._recalculateAndUpdateHeaderTotal(oEdit.po_id)
            .finally(function () { oView.setBusy(false); });
        }.bind(this),
        error: function () {
          oView.setBusy(false);
          MessageBox.error("Failed to save the item.");
        }
      });
    },

    /* ================== Delete ================== */

    onItemDelete: function () {
      var oCtx = this.getView().getBindingContext();
      if (!oCtx) return;

      var oItem  = oCtx.getObject();
      var oModel = this.getView().getModel();
      var sPath  = oCtx.getPath();
      var that   = this;

      MessageBox.confirm("Delete this product from the order?", {
        icon: MessageBox.Icon.Warning,
        actions: [MessageBox.Action.OK, MessageBox.Action.CANCEL],
        onClose: function (act) {
          if (act !== MessageBox.Action.OK) return;

          that.getView().setBusy(true);

          oModel.remove(sPath, {
            success: function () {
              MessageToast.show("Item deleted.");

              // Refresh to pull changed items; then recompute header total
              oModel.refresh(true);

              that._recalculateAndUpdateHeaderTotal(oItem.po_id)
                .finally(function () {
                  // Navigate back to mid column (OrderDetails) after deletion
                  var oRouter   = UIComponent.getRouterFor(that);
                  var oComp     = that.getOwnerComponent();
                  var oHelper   = oComp.getHelper && oComp.getHelper();
                  var sLayout2C = oHelper ? oHelper.getNextUIState(1).layout : "TwoColumnsMidExpanded";

                  oRouter.navTo("OrderDetails", {
                    poId: encodeURIComponent(oItem.po_id),
                    layout: sLayout2C
                  }, true);

                  that.getView().setBusy(false);
                });
            },
            error: function () {
              that.getView().setBusy(false);
              MessageBox.error("Delete failed.");
            }
          });
        }
      });
    },

    /* ================== Return Flow (Dialog) ================== */

    // Entry point from footer "Return" button
    onItemReturn: function () {
      var oCtx = this.getView().getBindingContext();
      if (!oCtx) return;

      var it = oCtx.getObject() || {};
      var maxQty = Number(it.qty);
      if (!isFinite(maxQty) || maxQty <= 0) {
        MessageBox.information("This item has no available quantity to return.");
        return;
      }

      // Prepare a local model for the dialog
      var oEdit = new JSONModel({
        poId: it.po_id,                 // use your service casing if different
        itemId: it.item_id,
        productId: it.product_id,
        uom: it.uom || "",
        currency: it.currency || "",
        unit_price: Number(it.unit_price) || 0,
        maxQty: maxQty,
        qty: Math.min(1, maxQty)        // default 1
      });
      this.getView().setModel(oEdit, "returnEdit");

      // Load/open the dialog fragment once
      if (!this._pReturnQtyDlg) {
        this._pReturnQtyDlg = Fragment.load({
          name: "project1.view.ReturnQty",
          id: this.getView().getId(),
          controller: this
        }).then(function (oDlg) {
          this.getView().addDependent(oDlg);
          return oDlg;
        }.bind(this));
      }
      this._pReturnQtyDlg.then(function (oDlg) { oDlg.open(); });
    },

    onReturnQtyLiveChange: function (oEvent) {
      var sVal = (oEvent.getParameter("value") || "").trim().replace(/[^0-9.,-]/g, "");
      // normalize comma
      if (sVal.indexOf(".") !== -1 && sVal.indexOf(",") !== -1) sVal = sVal.replace(/,/g, "");
      else if (sVal.indexOf(",") !== -1) sVal = sVal.replace(",", ".");
      var n = parseFloat(sVal);
      if (!isFinite(n)) n = 0;

      var m = this.getView().getModel("returnEdit");
      var max = Number(m.getProperty("/maxQty")) || 0;

      var sError = "";
      if (n <= 0) sError = "Quantity must be greater than 0.";
      else if (n > max) sError = "Quantity cannot exceed available (" + max + ").";

      m.setProperty("/qty", n);
      var oErr = sap.ui.getCore().byId(this.getView().getId() + "--retQtyError");
      if (oErr) {
        oErr.setText(sError);
        oErr.setVisible(!!sError);
      }
    },

    onReturnQtyCancel: function () {
      if (this._pReturnQtyDlg) {
        this._pReturnQtyDlg.then(function (oDlg) { oDlg.close(); });
      }
    },

    onReturnQtyOK: function () {
      var oView = this.getView();
      var m = oView.getModel("returnEdit");
      if (!m) return;

      var qty = Number(m.getProperty("/qty"));
      var max = Number(m.getProperty("/maxQty")) || 0;
      if (!isFinite(qty) || qty <= 0) {
        MessageBox.error("Quantity must be greater than 0.");
        return;
      }
      if (qty > max) {
        MessageBox.error("Quantity cannot exceed available (" + max + ").");
        return;
      }

      // Close dialog first (nicer UX)
      this.onReturnQtyCancel();

      // Build payload using *correct* price and computed amount
      var unit = Number(m.getProperty("/unit_price")) || 0;
      var amt  = +(qty * unit).toFixed(12);

      var oModel = oView.getModel();

      // Adjust these property *names* to your $metadata if needed
      var esName = "ReturnItems";
      var qtyScale = this._getDecimalScale(esName, "Qty");
      var upScale  = this._getDecimalScale(esName, "UnitPrice");
      var amtScale = this._getDecimalScale(esName, "Amount");

      var sQty = (qtyScale >= 0) ? qty.toFixed(qtyScale) : String(qty);
      var sUP  = (upScale  >= 0) ? unit.toFixed(upScale) : String(unit);
      var sAmt = (amtScale >= 0) ? amt.toFixed(amtScale) : String(amt);

      var oPayload = {
        PoId:        m.getProperty("/poId"),
        ItemId:      m.getProperty("/itemId"),
        ProductId:   m.getProperty("/productId"),
        Qty:         sQty,
        Uom:         m.getProperty("/uom"),
        UnitPrice:   sUP,
        Amount:      sAmt,
        Currency:    m.getProperty("/currency"),
        Status:      "Pending Approval"
      };

      oView.setBusy(true);
      oModel.create("/ReturnItems", oPayload, {
        success: function () {
          MessageToast.show("Added to Return Requests.");
          // Pull server values (including CreatedAt/CreatedBy)
        oModel.refresh(true);
          UIComponent.getRouterFor(this).navTo("ReturnRequests");
          oView.setBusy(false);
        }.bind(this),
        error: function (e) {
          oView.setBusy(false);
          // eslint-disable-next-line no-console
          console.error("[ReturnItems create] error:", e && (e.responseText || e));
          MessageBox.error("Create failed. See console for details.");
        }
      });
    },

    /* ================== Helpers ================== */

    /**
     * Get the decimal scale of a property from $metadata.
     * Returns -1 if "variable" or not present (no fixed scale).
     */
    _getDecimalScale: function (sEntitySet, sPropName) {
      var oModel = this.getView().getModel();
      var oMeta  = oModel.getMetaModel();
      var oES    = oMeta.getODataEntitySet(sEntitySet);
      var oET    = oES && oMeta.getODataEntityType(oES.entityType);
      if (!oET) return -1;

      // Property names in metadata are case-sensitive; try exact first
      var oProp = (oET.property || []).find(function (p) { return p.name === sPropName; });
      // If not found, try case-insensitive
      if (!oProp) {
        var low = sPropName.toLowerCase();
        oProp = (oET.property || []).find(function (p) { return p.name.toLowerCase() === low; });
      }
      if (!oProp) return -1;

      var sScale = oProp.scale;
      if (sScale == null || sScale === "variable") return -1;

      var i = parseInt(sScale, 10);
      return isFinite(i) ? i : -1;
    },

    /**
     * Reads all items of the PO, sums 'amount', and updates header total_amount.
     * If backend already recalculates header, this will just refresh and align values.
     */
    _recalculateAndUpdateHeaderTotal: function (sPoId) {
      var oModel = this.getView().getModel();
      var that   = this;

      return new Promise(function (resolve) {
        oModel.read("/PurchaseOrderItems", {
          urlParameters: { "$select": "po_id,amount" },
          filters: [ new Filter("po_id", FilterOperator.EQ, sPoId) ],
          success: function (oData) {
            var sum = (oData.results || []).reduce(function (acc, it) {
              var a = Number(it.amount); if (!isFinite(a)) a = 0;
              return acc + a;
            }, 0);

            var iHdrScale = that._getDecimalScale("PurchaseOrders", "total_amount");
            var sSum = (iHdrScale >= 0) ? sum.toFixed(iHdrScale) : String(sum);

            var sHeaderPath = "/" + oModel.createKey("PurchaseOrders", { po_id: sPoId });
            oModel.update(sHeaderPath, { total_amount: sSum }, {
              merge: true,
              eTag: "*",
              success: function () {
                oModel.refresh(true);
                resolve();
              },
              error: function () {
                // If header is computed server-side, a refresh will pick correct value
                oModel.refresh(true);
                resolve();
              }
            });
          },
          error: function () {
            // If read fails, best-effort refresh to align with backend
            oModel.refresh(true);
            resolve();
          }
        });
      });
    },

    /* ===================== FCL: Expand & Close ===================== */

    /**
     * Find the FlexibleColumnLayout hosting this app.
     * Tries OwnerComponent.byId("fcl"), then walks up the control tree.
     */
    _getFcl: function () {
      // Try via OwnerComponent id (recommended)
      var oComp = this.getOwnerComponent && this.getOwnerComponent();
      var oFcl = oComp && oComp.byId && oComp.byId("fcl");
      if (oFcl && oFcl.isA && oFcl.isA("sap.f.FlexibleColumnLayout")) return oFcl;

      // Fallback: climb up from the view to find an FCL ancestor
      var o = this.getView();
      while (o && !(o.isA && o.isA("sap.f.FlexibleColumnLayout"))) {
        o = o.getParent && o.getParent();
      }
      return o || null;
    },

    /**
     * Expand the END column (Item Details) to full screen; press again to shrink back.
     */
    onExpandPress: function () {
      var oFcl = this._getFcl();
      if (!oFcl) {
        MessageToast.show("FlexibleColumnLayout not found.");
        return;
      }

      var cur = oFcl.getLayout && oFcl.getLayout();
      var oBtn = this.byId("btnItemExpand");

      if (cur === LayoutType.EndColumnFullScreen) {
        // Return to the typical three-column layout with end expanded
        oFcl.setLayout(LayoutType.ThreeColumnsEndExpanded);
        oBtn && oBtn.setIcon("sap-icon://full-screen");
        oBtn && oBtn.setTooltip("Expand");
      } else {
        // Full screen the end column
        oFcl.setLayout(LayoutType.EndColumnFullScreen);
        oBtn && oBtn.setIcon("sap-icon://exit-full-screen");
        oBtn && oBtn.setTooltip("Exit Full Screen");
      }
    },

    /**
     * Close the item detail view and navigate back to Orders (master).
     * Also collapse to a single-column layout for clarity.
     */
    onClosePress: function () {
      var oFcl = this._getFcl();
      if (oFcl && oFcl.setLayout) {
        oFcl.setLayout(LayoutType.OneColumn); // back to orders list only
      }

      var oRouter = UIComponent.getRouterFor(this);
      if (oRouter) {
        oRouter.navTo("Orders", {}, true /* replace history */);
      }
    }

  });
});
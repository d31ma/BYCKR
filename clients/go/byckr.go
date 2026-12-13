// Package byckr drives the `byckr` binary's persistent NDJSON loop.
//
// Stdlib only. Requires the `byckr` binary on PATH (brew/scoop) or an explicit
// path. One long-lived subprocess keeps the engine warm across calls.
//
//	db, _ := byckr.Open("/path/to/db", "byckr")
//	defer db.Close()
//	db.CreateCollection("users", "document")
//	id, _ := db.PutData("users", map[string]any{"name": "Ada", "role": "admin"})
//	doc, _ := db.GetLatest("users", id.(string))
//	admins, _ := db.FindDocs("users", map[string]any{
//		"$ops": []any{map[string]any{"role": map[string]any{"$eq": "admin"}}}})
//
// Each operation method builds the request and returns the op's `result`
// (or an error if the op failed). Method names mirror the machine-protocol op
// names in Go's exported PascalCase. Request(op) remains a raw escape hatch
// returning the full response — use it for ops without a dedicated method.
package byckr

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os/exec"
	"strconv"
	"sync"
)

const (
	maxRequestBytes  = 1024 * 1024
	maxResponseBytes = 8 * 1024 * 1024
)

type Byckr struct {
	cmd  *exec.Cmd
	pipe io.WriteCloser
	in   *bufio.Writer
	out  *bufio.Reader
	mu   sync.Mutex
}

// Options configures the binary-backed client without changing the host process.
type Options struct {
	Binary string
	// Config is an optional application.json path.
	Config string
}

// QueueConsumerOptions configures one bounded decorated invocation.
type QueueConsumerOptions struct {
	MaxMessages         int
	VisibilityTimeoutMs int
	MaxAttempts         int
	RetryDelayMs        int
}

// QueueProcessResult summarizes how a decorated batch was settled.
type QueueProcessResult struct {
	Claimed      int
	Acknowledged int
	Retried      int
	DeadLettered int
}

// Error is a failed BYCKR operation. Code is the machine-protocol error code;
// use errors.As to read it.
type Error struct {
	Code    string
	Message string
}

func (e *Error) Error() string {
	return e.Message
}

// QueueHandler processes one native delivery object.
type QueueHandler func(delivery map[string]any) error

// Open starts a warm byckr process rooted at root. binary defaults to "byckr".
func Open(root, binary string) (*Byckr, error) {
	return OpenWithOptions(root, Options{Binary: binary})
}

// OpenWithOptions starts a warm BYCKR process with child-scoped configuration.
func OpenWithOptions(root string, options Options) (*Byckr, error) {
	binary := options.Binary
	if binary == "" {
		binary = "byckr"
	}
	args := []string{
		"exec", "--loop", "--root", root,
		"--max-request-bytes", strconv.Itoa(maxRequestBytes),
		"--max-response-bytes", strconv.Itoa(maxResponseBytes),
	}
	if options.Config != "" {
		args = append(args, "--config", options.Config)
	}
	cmd := exec.Command(binary, args...)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &Byckr{
		cmd: cmd, pipe: stdin, in: bufio.NewWriter(stdin),
		out: bufio.NewReaderSize(stdout, maxResponseBytes+2),
	}, nil
}

// op builds a request, sends it, and returns `result` (or an error on failure).
func (f *Byckr) op(name string, fields map[string]any) (any, error) {
	payload := map[string]any{"op": name}
	for k, v := range fields {
		if value, present := requestValue(v); present {
			payload[k] = value
		}
	}
	resp, err := f.Request(payload)
	if err != nil {
		return nil, err
	}
	if ok, _ := resp["ok"].(bool); !ok {
		return nil, responseError(resp)
	}
	return resp["result"], nil
}

// requestValue sends a nil map as an empty JSON object and omits other nil values.
func requestValue(value any) (any, bool) {
	if object, isObject := value.(map[string]any); isObject && object == nil {
		return map[string]any{}, true
	}
	return value, value != nil
}

func responseError(resp map[string]any) *Error {
	details, _ := resp["error"].(map[string]any)
	message, hasMessage := details["message"].(string)
	if !hasMessage {
		message = "byckr error"
	}
	code, _ := details["code"].(string)
	return &Error{Code: code, Message: message}
}

// --- Collections ---

func (f *Byckr) CreateCollection(collection, kind string) (any, error) {
	if kind == "" {
		kind = "document"
	}
	return f.op("createCollection", map[string]any{"collection": collection, "kind": kind})
}
func (f *Byckr) DropCollection(collection string) (any, error) {
	return f.op("dropCollection", map[string]any{"collection": collection})
}
func (f *Byckr) InspectCollection(collection string) (any, error) {
	return f.op("inspectCollection", map[string]any{"collection": collection})
}
func (f *Byckr) RebuildCollection(collection string) (any, error) {
	return f.op("rebuildCollection", map[string]any{"collection": collection})
}
func (f *Byckr) SetWordFields(collection string, fields []string) (any, error) {
	if fields == nil {
		fields = []string{}
	}
	return f.op("setWordFields", map[string]any{"collection": collection, "fields": fields})
}

// Durable serverless queue.
func (f *Byckr) QueuePublish(topic string, payload any, options map[string]any) (any, error) {
	fields := map[string]any{"topic": topic, "payload": payload}
	copyQueueOptions(fields, options, "delayMs", "idempotencyKey")
	return f.op("queuePublish", fields)
}
func (f *Byckr) QueueClaim(topic, group string, options map[string]any) (any, error) {
	fields := map[string]any{"topic": topic, "group": group}
	copyQueueOptions(fields, options, "maxMessages", "visibilityTimeoutMs", "maxAttempts")
	return f.op("queueClaim", fields)
}
func (f *Byckr) QueueAck(topic, group, id, receipt string) (any, error) {
	return f.op("queueAck", map[string]any{"topic": topic, "group": group, "id": id, "receipt": receipt})
}
func (f *Byckr) QueueNack(topic, group, id, receipt string, options map[string]any) (any, error) {
	fields := map[string]any{"topic": topic, "group": group, "id": id, "receipt": receipt}
	copyQueueOptions(fields, options, "delayMs", "reason")
	return f.op("queueNack", fields)
}
func (f *Byckr) QueueExtend(topic, group, id, receipt string, visibilityTimeoutMs int) (any, error) {
	return f.op("queueExtend", map[string]any{"topic": topic, "group": group, "id": id, "receipt": receipt, "visibilityTimeoutMs": visibilityTimeoutMs})
}
func (f *Byckr) QueueStats(topic, group string) (any, error) {
	return f.op("queueStats", map[string]any{"topic": topic, "group": group})
}
func (f *Byckr) QueueDeadLetters(topic, group string, limit int) (any, error) {
	return f.op("queueDeadLetters", map[string]any{"topic": topic, "group": group, "limit": limit})
}

// copyQueueOptions ignores unknown and protected request fields by construction.
func copyQueueOptions(fields, options map[string]any, allowed ...string) {
	for _, key := range allowed {
		if value, ok := options[key]; ok {
			fields[key] = value
		}
	}
}

// QueueProcess claims and settles one bounded batch. Handler errors are nacked.
func (f *Byckr) QueueProcess(topic, group string, handler QueueHandler, options QueueConsumerOptions) (QueueProcessResult, error) {
	if handler == nil {
		return QueueProcessResult{}, fmt.Errorf("queue handler is required")
	}
	if options.MaxMessages == 0 {
		options.MaxMessages = 1
	}
	if options.VisibilityTimeoutMs == 0 {
		options.VisibilityTimeoutMs = 30000
	}
	if options.MaxAttempts == 0 {
		options.MaxAttempts = 3
	}
	claimed, err := f.QueueClaim(topic, group, map[string]any{
		"maxMessages":         options.MaxMessages,
		"visibilityTimeoutMs": options.VisibilityTimeoutMs,
		"maxAttempts":         options.MaxAttempts,
	})
	if err != nil {
		return QueueProcessResult{}, err
	}
	deliveries, ok := claimed.([]any)
	if !ok {
		return QueueProcessResult{}, fmt.Errorf("byckr queue claim returned an invalid delivery list")
	}
	result := QueueProcessResult{Claimed: len(deliveries)}
	for _, item := range deliveries {
		delivery, ok := item.(map[string]any)
		if !ok {
			return result, fmt.Errorf("byckr queue claim returned an invalid delivery")
		}
		id, idOK := delivery["id"].(string)
		receipt, receiptOK := delivery["receipt"].(string)
		if !idOK || !receiptOK {
			return result, fmt.Errorf("byckr queue delivery lacks an id or receipt")
		}
		if handler(delivery) == nil {
			if _, err := f.QueueAck(topic, group, id, receipt); err != nil {
				return result, err
			}
			result.Acknowledged++
		} else {
			settled, err := f.QueueNack(topic, group, id, receipt, map[string]any{
				"delayMs": options.RetryDelayMs,
				"reason":  "queue handler failed",
			})
			if err != nil {
				return result, err
			}
			outcome, _ := settled.(map[string]any)
			if dead, _ := outcome["deadLettered"].(bool); dead {
				result.DeadLettered++
			} else {
				result.Retried++
			}
		}
	}
	return result, nil
}

// QueueConsumer returns Go's decorator-equivalent one-batch handler wrapper.
func (f *Byckr) QueueConsumer(topic, group string, handler QueueHandler, options QueueConsumerOptions) func() (QueueProcessResult, error) {
	return func() (QueueProcessResult, error) {
		return f.QueueProcess(topic, group, handler, options)
	}
}

// --- Documents ---

func (f *Byckr) PutData(collection string, data map[string]any) (any, error) {
	return f.op("putData", map[string]any{"collection": collection, "data": data})
}
func (f *Byckr) BatchPutData(collection string, batch []any) (any, error) {
	return f.op("batchPutData", map[string]any{"collection": collection, "batch": batch})
}
func (f *Byckr) GetDoc(collection, id string) (any, error) {
	return f.op("getDoc", map[string]any{"collection": collection, "id": id})
}
func (f *Byckr) GetMeta(collection, id string) (any, error) {
	return f.op("getMeta", map[string]any{"collection": collection, "id": id})
}
func (f *Byckr) SetMeta(collection, id string, meta map[string]any) (any, error) {
	return f.op("setMeta", map[string]any{"collection": collection, "id": id, "meta": meta})
}
func (f *Byckr) GetLatest(collection, id string) (any, error) {
	return f.op("getLatest", map[string]any{"collection": collection, "id": id})
}
func (f *Byckr) PatchDoc(collection, id string, newDoc map[string]any) (any, error) {
	return f.op("patchDoc", map[string]any{"collection": collection, "id": id, "newDoc": newDoc})
}
func (f *Byckr) PatchDocs(collection string, update map[string]any) (any, error) {
	return f.op("patchDocs", map[string]any{"collection": collection, "update": update})
}
func (f *Byckr) DelDoc(collection, id string) (any, error) {
	return f.op("delDoc", map[string]any{"collection": collection, "id": id})
}
func (f *Byckr) DelDocs(collection string, criteria map[string]any) (any, error) {
	return f.op("delDocs", map[string]any{"collection": collection, "delete": criteria})
}
func (f *Byckr) RestoreDoc(collection, id string) (any, error) {
	return f.op("restoreDoc", map[string]any{"collection": collection, "id": id})
}

// --- Query ---

func (f *Byckr) FindDocs(collection string, query map[string]any) (any, error) {
	return f.op("findDocs", map[string]any{"collection": collection, "query": query})
}
func (f *Byckr) FindDeletedDocs(collection string, query map[string]any) (any, error) {
	return f.op("findDeletedDocs", map[string]any{"collection": collection, "query": query})
}
func (f *Byckr) FindDocsPage(collection string, query, page map[string]any) (any, error) {
	return f.op("findDocs", map[string]any{"collection": collection, "query": query, "page": page})
}

// FindPage returns one page of a query with $sort: {items, nextCursor}. Pass nextCursor as $after for the next page.
func (f *Byckr) FindPage(collection string, query map[string]any) (any, error) {
	return f.op("findDocs", map[string]any{"collection": collection, "query": query})
}
func (f *Byckr) FindDeletedDocsPage(collection string, query, page map[string]any) (any, error) {
	return f.op("findDeletedDocs", map[string]any{"collection": collection, "query": query, "page": page})
}
func (f *Byckr) Changes(collection string, after *string, limit *int) (any, error) {
	fields := map[string]any{"collection": collection, "after": after}
	if limit != nil {
		fields["limit"] = *limit
	}
	return f.op("changes", fields)
}
func (f *Byckr) JoinDocs(join map[string]any) (any, error) {
	return f.op("joinDocs", map[string]any{"join": join})
}
func (f *Byckr) ExecuteSQL(sql string) (any, error) {
	return f.op("executeSQL", map[string]any{"sql": sql})
}

// Sql runs raw SQL, built with fmt.Sprintf. Values are inlined verbatim —
// escape/validate untrusted input yourself.
func (f *Byckr) Sql(query string) (any, error) {
	return f.ExecuteSQL(query)
}
func (f *Byckr) ImportBulkData(collection, url string) (any, error) {
	return f.op("importBulkData", map[string]any{"collection": collection, "url": url})
}

// Request sends one raw machine-protocol op and returns the full response.
func (f *Byckr) Request(op map[string]any) (map[string]any, error) {
	line, err := json.Marshal(op)
	if err != nil {
		return nil, err
	}
	if len(line) > maxRequestBytes {
		return nil, fmt.Errorf("BYCKR request exceeds %d bytes", maxRequestBytes)
	}
	f.mu.Lock() // ponytail: one call in flight; drop the lock only if you pipeline
	defer f.mu.Unlock()
	if _, err := f.in.Write(append(line, '\n')); err != nil {
		return nil, err
	}
	if err := f.in.Flush(); err != nil {
		return nil, err
	}
	reply, err := f.out.ReadSlice('\n')
	if err != nil || len(reply) == 0 || reply[len(reply)-1] != '\n' || len(reply)-1 > maxResponseBytes {
		_ = f.cmd.Process.Kill()
		if err != nil {
			return nil, fmt.Errorf("byckr response framing failed: %w", err)
		}
		return nil, fmt.Errorf("BYCKR response exceeds %d bytes", maxResponseBytes)
	}
	var resp map[string]any
	if err := json.Unmarshal(reply, &resp); err != nil {
		_ = f.cmd.Process.Kill()
		return nil, err
	}
	return resp, nil
}

// Close ends the process by closing stdin and waiting for exit.
func (f *Byckr) Close() error {
	_ = f.pipe.Close()
	return f.cmd.Wait()
}

// Collection returns a collection-scoped facade with short method names, so
// db.Collection("users").Put(data) reads like the browser client.
func (f *Byckr) Collection(name string) *Collection {
	return &Collection{byckr: f, name: name}
}

// Collection is a collection-scoped view; methods drop the leading collection arg.
type Collection struct {
	byckr *Byckr
	name string
}

func (c *Collection) Create(kind string) (any, error) { return c.byckr.CreateCollection(c.name, kind) }
func (c *Collection) Drop() (any, error)              { return c.byckr.DropCollection(c.name) }
func (c *Collection) Inspect() (any, error)           { return c.byckr.InspectCollection(c.name) }
func (c *Collection) Rebuild() (any, error)           { return c.byckr.RebuildCollection(c.name) }
func (c *Collection) Words(fields []string) (any, error) {
	return c.byckr.SetWordFields(c.name, fields)
}
func (c *Collection) Put(data map[string]any) (any, error) {
	return c.byckr.PutData(c.name, data)
}
func (c *Collection) Get(id string) (any, error)     { return c.byckr.GetDoc(c.name, id) }
func (c *Collection) GetMeta(id string) (any, error) { return c.byckr.GetMeta(c.name, id) }
func (c *Collection) SetMeta(id string, meta map[string]any) (any, error) {
	return c.byckr.SetMeta(c.name, id, meta)
}
func (c *Collection) Latest(id string) (any, error) { return c.byckr.GetLatest(c.name, id) }
func (c *Collection) Patch(id string, newDoc map[string]any) (any, error) {
	return c.byckr.PatchDoc(c.name, id, newDoc)
}
func (c *Collection) Delete(id string) (any, error)  { return c.byckr.DelDoc(c.name, id) }
func (c *Collection) Restore(id string) (any, error) { return c.byckr.RestoreDoc(c.name, id) }
func (c *Collection) Find(query map[string]any) (any, error) {
	return c.byckr.FindDocs(c.name, query)
}
func (c *Collection) FindPage(query, page map[string]any) (any, error) {
	return c.byckr.FindDocsPage(c.name, query, page)
}
func (c *Collection) Page(query map[string]any) (any, error) {
	return c.byckr.FindPage(c.name, query)
}

func (c *Collection) Changes(after *string, limit *int) (any, error) {
	return c.byckr.Changes(c.name, after, limit)
}

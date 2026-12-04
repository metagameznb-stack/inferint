// The worker wire format predates System.Text.Json. Preserve its compact JSON,
// property order, HTML/control escaping, integer types and BOM-free UTF-8.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;
using System.Text;
using System.Text.Json;

namespace System.Web.Script.Serialization {
  public sealed class JavaScriptSerializer {
    public int MaxJsonLength {get;set;} = 2097152;
    public T Deserialize<T>(string text) {
      if(text.Length>MaxJsonLength)throw new ArgumentException("JSON exceeds its length limit");
      using(var doc=JsonDocument.Parse(text,new JsonDocumentOptions {MaxDepth=100}))return (T)Read(doc.RootElement);
    }
    static object Read(JsonElement value) {
      switch(value.ValueKind) {
        case JsonValueKind.Object:
          var map=new Dictionary<string,object>();foreach(var p in value.EnumerateObject())map[p.Name]=Read(p.Value);return map;
        case JsonValueKind.Array:
          var items=new ArrayList();foreach(var item in value.EnumerateArray())items.Add(Read(item));return items;
        case JsonValueKind.String:return value.GetString();
        case JsonValueKind.True:return true;
        case JsonValueKind.False:return false;
        case JsonValueKind.Null:return null;
        case JsonValueKind.Number:
          // Framework treated exponent notation as Double, even when Decimal
          // could represent it. That choice changes the serialized wire bytes.
          string raw=value.GetRawText();
          if(raw.IndexOf('e')<0&&raw.IndexOf('E')<0){
            if(raw.IndexOf('.')<0){if(value.TryGetInt32(out var i))return i;if(value.TryGetInt64(out var l))return l;}
            if(value.TryGetDecimal(out var d))return d;
          }
          return value.GetDouble();
        default:throw new ArgumentException("Unsupported JSON value");
      }
    }
    public string Serialize(object value) {var text=new StringBuilder();Write(text,value,0);if(text.Length>MaxJsonLength)throw new ArgumentException("JSON exceeds its length limit");return text.ToString();}
    static void String(StringBuilder text,string value) {
      text.Append('"');foreach(char c in value) {
        switch(c) {
          case '"':text.Append("\\\"");break;
          case '\\':text.Append("\\\\");break;
          case '\b':text.Append("\\b");break;
          case '\f':text.Append("\\f");break;
          case '\n':text.Append("\\n");break;
          case '\r':text.Append("\\r");break;
          case '\t':text.Append("\\t");break;
          default:
            if(c<' '||c=='\''||c=='<'||c=='>'||c=='&'||c=='\u0085'||c=='\u2028'||c=='\u2029')text.Append("\\u").Append(((int)c).ToString("x4",CultureInfo.InvariantCulture));
            else text.Append(c);break;
        }
      }text.Append('"');
    }
    static void Write(StringBuilder text,object value,int depth) {
      if(depth>100)throw new ArgumentException("JSON exceeds its recursion limit");
      if(value==null){text.Append("null");return;}
      if(value is string||value is char||value is Guid){String(text,Convert.ToString(value,CultureInfo.InvariantCulture));return;}
      if(value is bool){text.Append((bool)value?"true":"false");return;}
      if(value is DateTime){text.Append("\"\\/Date(").Append((((DateTime)value).ToUniversalTime().Ticks-621355968000000000L)/10000).Append(")\\/\"");return;}
      if(value is Enum){text.Append(Convert.ToInt64(value,CultureInfo.InvariantCulture));return;}
      // Framework's round-trip formatter used 7/15 digits first and only used
      // 9/17 when necessary. .NET Core's shortest-round-trip output differs.
      if(value is float){float number=(float)value;string formatted=number.ToString("G7",CultureInfo.InvariantCulture);text.Append(float.Parse(formatted,CultureInfo.InvariantCulture)==number?formatted:number.ToString("G9",CultureInfo.InvariantCulture));return;}
      if(value is double){double number=(double)value;string formatted=number.ToString("G15",CultureInfo.InvariantCulture);text.Append(double.Parse(formatted,CultureInfo.InvariantCulture)==number?formatted:number.ToString("G17",CultureInfo.InvariantCulture));return;}
      if(value is IConvertible&&value.GetType().IsPrimitive||value is decimal){text.Append(Convert.ToString(value,CultureInfo.InvariantCulture));return;}
      bool comma=false;
      if(value is IDictionary) {
        text.Append('{');foreach(DictionaryEntry p in (IDictionary)value){if(comma)text.Append(',');comma=true;String(text,Convert.ToString(p.Key,CultureInfo.InvariantCulture));text.Append(':');Write(text,p.Value,depth+1);}text.Append('}');return;
      }
      if(value is IEnumerable) {
        text.Append('[');foreach(object item in (IEnumerable)value){if(comma)text.Append(',');comma=true;Write(text,item,depth+1);}text.Append(']');return;
      }
      text.Append('{');
      foreach(var field in value.GetType().GetFields(BindingFlags.Public|BindingFlags.Instance)){if(comma)text.Append(',');comma=true;String(text,field.Name);text.Append(':');Write(text,field.GetValue(value),depth+1);}
      foreach(var property in value.GetType().GetProperties(BindingFlags.Public|BindingFlags.Instance)){if(!property.CanRead||property.GetIndexParameters().Length!=0)continue;if(comma)text.Append(',');comma=true;String(text,property.Name);text.Append(':');Write(text,property.GetValue(value),depth+1);}
      text.Append('}');
    }
  }
}
